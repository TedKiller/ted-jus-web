import React from 'react';
import { X } from 'lucide-react';

interface RedStarCloseButtonProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  title?: string;
  size?: 'xs' | 'sm';
  className?: string;
}

/**
 * Botão de fechamento padrão Windows ('X') para abas, cartões e painéis internos.
 */
export const RedStarCloseButton: React.FC<RedStarCloseButtonProps> = ({
  onClick,
  title = 'Fechar janela / documento (X)',
  size = 'sm',
  className = '',
}) => {
  const iconCls = size === 'xs' ? 'w-3.5 h-3.5' : 'w-4 h-4';
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className={`inline-flex items-center justify-center p-0.5 rounded-sm text-[#8B949E] hover:text-white hover:bg-[#E81123] transition-colors cursor-pointer shrink-0 ${className}`}
    >
      <X className={iconCls} strokeWidth={2} />
    </button>
  );
};
