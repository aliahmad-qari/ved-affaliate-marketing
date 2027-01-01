import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost';
  size?: 'sm' | 'md' | 'lg';
  fullWidth?: boolean;
  children: React.ReactNode;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  ...props
}) => {
  const baseStyles =
    'inline-flex items-center justify-center font-medium rounded-lg transition-all duration-150 cursor-pointer whitespace-nowrap select-none disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#F59E0B]/50 active:scale-[0.98]';

  const sizeStyles = {
    sm: 'text-xs px-3.5 py-2 min-h-[36px] gap-1.5',
    md: 'text-sm px-5 py-2.5 min-h-[44px] gap-2',
    lg: 'text-base px-6 py-3.5 min-h-[48px] gap-2.5',
  };

  const variantStyles = {
    primary:
      'ved-primary-button bg-[#DC2626] hover:bg-[#991B1B] text-white font-semibold shadow-sm hover:shadow-[0_8px_24px_-8px_rgba(153,27,27,0.55)]',
    secondary:
      'bg-[#1E293B] hover:bg-[#0F172A] text-white border border-[#CBD5E1]/30 hover:border-[#F59E0B]/60 shadow-sm',
    outline:
      'bg-transparent hover:bg-[#F1F5F9] text-[#0B0F17] border border-[#CBD5E1] hover:border-[#D97706]',
    ghost:
      'bg-transparent hover:bg-[#F1F5F9] text-[#64748B] hover:text-[#0B0F17]',
  };

  const widthStyle = fullWidth ? 'w-full' : '';

  return (
    <button
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${widthStyle} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
};
