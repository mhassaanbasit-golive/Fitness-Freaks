import React from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../components/ui/Button';

export const NotFoundPage: React.FC = () => (
  <div className="min-h-dvh bg-[#050505] text-[#F4F4F0] flex flex-col items-center justify-center p-6 text-center">
    <div className="hero-num text-[76px] sm:text-[108px] text-[#E6FF3F]">404</div>
    <h1 className="font-display text-[24px] sm:text-[32px] font-bold mt-2">Page not found</h1>
    <p className="mt-2 text-[15px] text-[#A8A8A2] max-w-[360px]">
      This page does not exist or is turned off.
    </p>
    <Link to="/" className="mt-6">
      <Button variant="primary" size="md">
        Back to Today
      </Button>
    </Link>
  </div>
);
