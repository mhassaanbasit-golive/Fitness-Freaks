import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera } from '@phosphor-icons/react';
import { apiFetch } from '../lib/api';
import {
  addMonthsClampedClient,
  formatHuman,
  formatPhoneLocal,
  normalisePhoneClient,
  resizeAndCompressPhoto,
} from '../lib/format';
import { type PaymentMethodPref } from '../lib/prefs';
import { Avatar } from './ui/Avatar';
import { Button } from './ui/Button';
import { Input, Switch, Textarea } from './ui/Controls';
import { DatePicker } from './ui/DatePicker';
import { Drawer } from './ui/Drawer';
import { useToast } from './ui/Toast';

interface MemberFormDrawerProps {
  open: boolean;
  memberId?: string | null;
  todayStr: string;
  featureAttendance?: boolean;
  onClose: () => void;
  onSaved?: (id: string) => void;
}

const METHODS: Array<{ value: PaymentMethodPref; label: string }> = [
  { value: 'cash', label: 'Cash' },
  { value: 'easypaisa', label: 'Easypaisa' },
  { value: 'jazzcash', label: 'JazzCash' },
  { value: 'bank', label: 'Bank' },
  { value: 'other', label: 'Other' },
];

export const MemberFormDrawer: React.FC<MemberFormDrawerProps> = ({
  open,
  memberId,
  todayStr,
  featureAttendance = false,
  onClose,
  onSaved,
}) => {
  const isEdit = Boolean(memberId);
  const qc = useQueryClient();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [joinDate, setJoinDate] = useState(todayStr);
  const [monthlyFee, setMonthlyFee] = useState('5000');
  const [discount, setDiscount] = useState('0');
  const [notes, setNotes] = useState('');
  const [deviceUserId, setDeviceUserId] = useState('');
  const [firstMonthPaid, setFirstMonthPaid] = useState(true);
  const [method, setMethod] = useState<PaymentMethodPref>('cash');
  const [photoData, setPhotoData] = useState<string | null>(null);
  const [hasExistingPhoto, setHasExistingPhoto] = useState(false);
  const [dupMember, setDupMember] = useState<{ id: string; full_name: string; member_code: string } | null>(null);
  const [error, setError] = useState('');

  const { data: settingsData } = useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<{ settings: { default_fee: number } }>('/api/settings'),
    enabled: open && !isEdit,
  });

  const { data: existingData } = useQuery({
    queryKey: ['member', memberId],
    queryFn: () =>
      apiFetch<{
        member: {
          id: string;
          member_code: string;
          full_name: string;
          phone: string | null;
          email: string | null;
          has_photo: boolean;
          join_date: string;
          monthly_fee: number;
          discount: number;
          notes: string | null;
          device_user_id: string | null;
        };
      }>(`/api/members/${memberId}`),
    enabled: open && isEdit && Boolean(memberId),
  });

  useEffect(() => {
    if (!open) return;
    setError('');
    setDupMember(null);
    setPhotoData(null);
    if (!isEdit) {
      setFullName('');
      setPhone('');
      setEmail('');
      setJoinDate(todayStr);
      setMonthlyFee(String(settingsData?.settings.default_fee ?? 5000));
      setDiscount('0');
      setNotes('');
      setDeviceUserId('');
      setFirstMonthPaid(true);
      setMethod('cash');
      setHasExistingPhoto(false);
    }
  }, [open, isEdit, todayStr, settingsData?.settings.default_fee]);

  useEffect(() => {
    if (!open || !isEdit || !existingData?.member) return;
    const m = existingData.member;
    setFullName(m.full_name);
    setPhone(formatPhoneLocal(m.phone));
    setEmail(m.email ?? '');
    setJoinDate(m.join_date);
    setMonthlyFee(String(m.monthly_fee));
    setDiscount(String(m.discount));
    setNotes(m.notes ?? '');
    setDeviceUserId(m.device_user_id ?? '');
    setHasExistingPhoto(m.has_photo);
  }, [open, isEdit, existingData]);

  const checkPhoneDuplicate = async (rawPhone: string) => {
    const check = normalisePhoneClient(rawPhone);
    if (!check.ok) {
      setDupMember(null);
      return;
    }
    try {
      const res = await apiFetch<{ duplicate: { id: string; full_name: string; member_code: string } | null }>(
        `/api/members/check-phone?phone=${encodeURIComponent(rawPhone)}${memberId ? `&exclude_id=${memberId}` : ''}`
      );
      setDupMember(res.duplicate);
    } catch {
      // ignore
    }
  };

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    try {
      const compressed = await resizeAndCompressPhoto(file);
      setPhotoData(compressed);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      if (isEdit && memberId) {
        await apiFetch(`/api/members/${memberId}`, {
          method: 'PATCH',
          body: JSON.stringify({
            full_name: fullName.trim(),
            phone: phone.trim(),
            email: email.trim() || null,
            monthly_fee: Number(monthlyFee) || 0,
            discount: Number(discount) || 0,
            notes: notes.trim() || null,
            device_user_id: featureAttendance ? deviceUserId.trim() || null : undefined,
          }),
        });
        if (photoData) {
          await apiFetch(`/api/members/${memberId}/photo`, {
            method: 'POST',
            body: JSON.stringify({ photo_data: photoData }),
          });
        }
        return memberId;
      }

      const res = await apiFetch<{ id: string }>('/api/members', {
        method: 'POST',
        body: JSON.stringify({
          full_name: fullName.trim(),
          phone: phone.trim(),
          email: email.trim() || null,
          join_date: joinDate,
          monthly_fee: Number(monthlyFee) || 0,
          discount: Number(discount) || 0,
          notes: notes.trim() || null,
          first_month_paid: firstMonthPaid,
          method,
          device_user_id: featureAttendance ? deviceUserId.trim() || null : null,
          photo_data: photoData,
        }),
      });
      return res.id;
    },
    onSuccess: async (savedId) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['members'] }),
        qc.invalidateQueries({ queryKey: ['today'] }),
        qc.invalidateQueries({ queryKey: ['member', savedId] }),
        qc.invalidateQueries({ queryKey: ['payments'] }),
      ]);
      showToast({ message: isEdit ? 'Member updated.' : 'Member added.', tone: 'success' });
      onSaved?.(savedId);
      onClose();
    },
    onError: (err: Error) => {
      setError(err.message);
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (fullName.trim().length < 2) {
      setError('Enter the member name.');
      return;
    }
    const phoneCheck = normalisePhoneClient(phone);
    if (!phoneCheck.ok) {
      setError(phoneCheck.error);
      return;
    }
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.');
      return;
    }
    saveMutation.mutate();
  };

  const nextDueLabel = (() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(joinDate)) return '';
    const anchor = Number(joinDate.slice(8, 10));
    const due = firstMonthPaid ? addMonthsClampedClient(joinDate, 1, anchor) : joinDate;
    return formatHuman(due);
  })();

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={isEdit ? 'Edit member' : 'Add member'}
      subtitle={isEdit ? 'Fee and discount changes apply to future unpaid cycles.' : undefined}
    >
      <form onSubmit={handleSubmit} className="space-y-5">
        <div className="flex items-center gap-4">
          {photoData ? (
            <img src={photoData} alt="Preview" className="h-16 w-16 rounded-[20px] object-cover border border-white/15" />
          ) : (
            <Avatar
              memberId={memberId ?? undefined}
              name={fullName || 'New Member'}
              hasPhoto={hasExistingPhoto}
              size={64}
              rounded="square"
            />
          )}
          <label className="inline-flex min-h-[44px] items-center gap-2 rounded-full bg-[#1A1A1A] border border-white/10 px-4 py-2 text-[14px] font-medium text-[#F4F4F0] hover:bg-[#242424] cursor-pointer">
            <Camera weight="light" size={18} />
            <span>{photoData || hasExistingPhoto ? 'Change photo' : 'Add photo'}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handlePhotoPick} className="hidden" />
          </label>
        </div>

        <Input
          id="m-name"
          label="Full name"
          placeholder="e.g. Ali Raza"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
        />

        <div>
          <Input
            id="m-phone"
            label="Phone number"
            placeholder="0300 1234567"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            onBlur={() => checkPhoneDuplicate(phone)}
            required
          />
          {dupMember ? (
            <p className="mt-1.5 text-[13px] text-[#FF8A1F]">
              Same phone is already used by{' '}
              <Link to={`/members/${dupMember.id}`} onClick={onClose} className="underline">
                {dupMember.full_name} ({dupMember.member_code})
              </Link>
              .
            </p>
          ) : null}
        </div>

        <Input
          id="m-email"
          label="Email (optional)"
          type="email"
          placeholder="name@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />

        {!isEdit ? <DatePicker id="m-join" label="Join date" value={joinDate} onChange={setJoinDate} /> : null}

        <div className="grid grid-cols-2 gap-3">
          <Input
            id="m-fee"
            label="Monthly fee (Rs)"
            inputMode="numeric"
            value={monthlyFee}
            onChange={(e) => setMonthlyFee(e.target.value.replace(/[^\d]/g, ''))}
            className="font-num"
          />
          <Input
            id="m-discount"
            label="Discount (Rs)"
            inputMode="numeric"
            value={discount}
            onChange={(e) => setDiscount(e.target.value.replace(/[^\d]/g, ''))}
            hint="Applies to future fees"
            className="font-num"
          />
        </div>

        {featureAttendance ? (
          <Input
            id="m-device-id"
            label="Device ID (optional)"
            placeholder="Fingerprint user ID"
            value={deviceUserId}
            onChange={(e) => setDeviceUserId(e.target.value)}
          />
        ) : null}

        {!isEdit ? (
          <div className="rounded-[20px] bg-[#1A1A1A] border border-white/[0.08] p-4 space-y-3">
            <Switch
              id="m-first-paid"
              label="First month paid at joining"
              description="Records the first fee payment today."
              checked={firstMonthPaid}
              onChange={setFirstMonthPaid}
            />
            {firstMonthPaid ? (
              <div className="flex flex-wrap gap-2 pt-1">
                {METHODS.map((m) => (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => setMethod(m.value)}
                    className={`min-h-[40px] rounded-full px-3.5 text-[13px] font-medium border transition-colors ${
                      method === m.value
                        ? 'bg-[#E6FF3F] text-[#0E0E0E] border-[#E6FF3F]'
                        : 'bg-[#121212] text-[#A8A8A2] border-white/10'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <Textarea
          id="m-notes"
          label="Notes (optional)"
          rows={3}
          placeholder="Any helpful note..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        {error ? <p className="text-[14px] text-[#FF3B1F]">{error}</p> : null}

        {!isEdit && nextDueLabel ? (
          <p className="text-[13px] text-[#A8A8A2]">
            Next fee due: <span className="font-medium text-[#E6FF3F]">{nextDueLabel}</span>
          </p>
        ) : null}

        <div className="pt-2 flex items-center justify-end gap-3">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="lg" magnetic loading={saveMutation.isPending}>
            {isEdit ? 'Save changes' : 'Save member'}
          </Button>
        </div>
      </form>
    </Drawer>
  );
};
