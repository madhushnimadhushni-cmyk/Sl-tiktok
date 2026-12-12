import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { getNextPasswordInputType } from '../utils/feedHelpers';

export interface PasswordInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  leftIcon?: React.ReactNode;
  containerClassName?: string;
  toggleAriaLabelShow?: string;
  toggleAriaLabelHide?: string;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  leftIcon,
  className = '',
  containerClassName = '',
  toggleAriaLabelShow = 'Show password',
  toggleAriaLabelHide = 'Hide password',
  disabled,
  ...rest
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className={`relative w-full ${containerClassName}`}>
      {leftIcon && (
        <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-500 flex items-center">
          {leftIcon}
        </div>
      )}
      <input
        {...rest}
        disabled={disabled}
        type={getNextPasswordInputType(visible)}
        className={`${className} pr-11`}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => setVisible((prev) => !prev)}
        aria-label={visible ? toggleAriaLabelHide : toggleAriaLabelShow}
        aria-pressed={visible}
        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};
