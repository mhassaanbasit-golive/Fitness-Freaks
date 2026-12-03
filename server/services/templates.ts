export interface MessageTemplateItem {
  emailSubject: string;
  emailBody: string;
  whatsappBody: string;
}

export interface TemplatesConfig {
  pre_due: MessageTemplateItem;
  paid_confirmation: MessageTemplateItem;
  overdue_2_4: MessageTemplateItem;
  overdue_5_9: MessageTemplateItem;
  overdue_10_plus: MessageTemplateItem;
  due_today: MessageTemplateItem;
}

export const DEFAULT_TEMPLATES: TemplatesConfig = {
  pre_due: {
    emailSubject: 'A small heads-up from Fitness Freaks',
    emailBody: `Hi {first_name},
Your monthly fee of Rs {amount} is due on {due_date}, just 2 days from now.
Your muscles are on schedule. Let's keep the fee on schedule too.
You can pay at the front desk by cash, Easypaisa, JazzCash or bank transfer.
Thanks for training with us.
Team Fitness Freaks
{gym_phone}`,
    whatsappBody:
      'Hi {first_name}, this is Fitness Freaks. Your monthly fee of Rs {amount} is due on {due_date}. Your muscles are on schedule, let\'s keep the fee on schedule too. Thank you!',
  },
  paid_confirmation: {
    emailSubject: 'Fee received. Thank you, {first_name}',
    emailBody: `Hi {first_name},
We received Rs {amount} for {period}. Thank you.
Your next fee is due on {next_due_date}.
Now go and lift something heavy.
Team Fitness Freaks
{gym_phone}`,
    whatsappBody:
      'Hi {first_name}, we received your Rs {amount} for {period}. Thank you! Your next fee is due on {next_due_date}. Now go lift something heavy.',
  },
  overdue_2_4: {
    emailSubject: 'Friendly reminder from Fitness Freaks',
    emailBody: `Hi {first_name},
A small reminder: your fee of Rs {balance} was due on {due_date} and we have not received it yet.
Easy fix: pass by the front desk when you come in. If you already paid, just reply and tell us.
Thank you,
Team Fitness Freaks
{gym_phone}`,
    whatsappBody:
      'Hi {first_name}, a friendly reminder from Fitness Freaks: your fee of Rs {balance} was due on {due_date}. Please clear it when you pass by the front desk. If you already paid, tell us and we will fix our record. Thank you!',
  },
  overdue_5_9: {
    emailSubject: 'Your fee is {days_late} days late',
    emailBody: `Hi {first_name},
Your fee of Rs {balance} is now {days_late} days late. Please clear it when you can.
If something came up, just tell us. We are happy to sort it out together.
Team Fitness Freaks
{gym_phone}`,
    whatsappBody:
      'Hi {first_name}, your fee of Rs {balance} is now {days_late} days late. Please clear it when you can. If something came up, just tell us, we will sort it out. Thank you!',
  },
  overdue_10_plus: {
    emailSubject: 'We miss you at Fitness Freaks',
    emailBody: `Hi {first_name},
It has been {days_late} days and Rs {balance} is still open. The dumbbells have not got any lighter while you were away.
Please clear the fee or tell us when you plan to. If you want to pause your membership, we can freeze it.
Team Fitness Freaks
{gym_phone}`,
    whatsappBody:
      'Hi {first_name}, it has been {days_late} days and Rs {balance} is still open. Please clear it or tell us when you plan to. If you want to pause, we can freeze your membership. Thank you, Fitness Freaks.',
  },
  due_today: {
    emailSubject: 'Your fee is due today',
    emailBody:
      'Hi {first_name}, your fee of Rs {amount} is due today. You can pay at the front desk. Thank you! Team Fitness Freaks.',
    whatsappBody:
      'Hi {first_name}, your fee of Rs {amount} is due today. You can pay at the front desk. Thank you! Fitness Freaks.',
  },
};

export interface TemplateVariables {
  first_name?: string;
  full_name?: string;
  amount?: string;
  balance?: string;
  due_date?: string;
  days_late?: string | number;
  next_due_date?: string;
  gym_name?: string;
  gym_phone?: string;
  manager_name?: string;
  period?: string;
}

export function renderTemplateText(template: string, vars: TemplateVariables): string {
  const map: Record<string, string> = {
    first_name: vars.first_name ?? '',
    full_name: vars.full_name ?? '',
    amount: vars.amount ?? '',
    balance: vars.balance ?? '',
    due_date: vars.due_date ?? '',
    days_late: vars.days_late !== undefined && vars.days_late !== null ? String(vars.days_late) : '',
    next_due_date: vars.next_due_date ?? '',
    gym_name: vars.gym_name ?? 'Fitness Freaks',
    gym_phone: vars.gym_phone ?? '',
    manager_name: vars.manager_name ?? '',
    period: vars.period ?? '',
  };

  let out = template.replace(/\{([a-z_]+)\}/g, (_, key: string) => map[key] ?? '');
  // Clean lines that become blank after stripping missing variables and collapse double spaces
  out = out
    .split('\n')
    .map((line) => line.replace(/[ \t]{2,}/g, ' ').trimEnd())
    .filter((line, idx, arr) => !(line.trim() === '' && (idx === arr.length - 1 || arr[idx - 1]?.trim() === '')))
    .join('\n')
    .trim();
  return out;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderEmailHtml(params: {
  gymName: string;
  gymAddress: string;
  bodyText: string;
}): string {
  const safeGym = escapeHtml(params.gymName.toUpperCase());
  const safeAddress = escapeHtml(params.gymAddress);
  const paragraphs = params.bodyText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(
      (line) =>
        `<p style="margin:0 0 14px 0;color:#F4F4F0;font-size:16px;line-height:1.6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">${escapeHtml(line)}</p>`
    )
    .join('\n');

  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:24px 12px;background-color:#050505;color:#F4F4F0;">
  <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px;margin:0 auto;background-color:#121212;border:1px solid #242424;border-radius:20px;overflow:hidden;">
    <tr>
      <td style="height:4px;background:linear-gradient(90deg,#FF8A1F 0%,#FF5A1F 55%,#E6FF3F 100%);font-size:0;line-height:0;">&nbsp;</td>
    </tr>
    <tr>
      <td style="padding:32px 32px 20px 32px;">
        <div style="font-size:18px;font-weight:800;letter-spacing:0.06em;color:#F4F4F0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;margin-bottom:24px;">${safeGym}</div>
        ${paragraphs}
      </td>
    </tr>
    <tr>
      <td style="padding:20px 32px 28px 32px;border-top:1px solid #242424;">
        <p style="margin:0;color:#A8A8A2;font-size:13px;line-height:1.5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;">
          ${escapeHtml(params.gymName)}, ${safeAddress}. Reply to this email and the front desk will read it.
        </p>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export function selectOverdueTemplateKey(daysLate: number): 'overdue_2_4' | 'overdue_5_9' | 'overdue_10_plus' {
  if (daysLate >= 10) return 'overdue_10_plus';
  if (daysLate >= 5) return 'overdue_5_9';
  return 'overdue_2_4';
}
