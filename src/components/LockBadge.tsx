import { Lock } from 'lucide-react';

/**
 * The little padlock on a locked gift: a red disc with the lock drawn well inside it (the icon itself
 * isn't made round, which would clip its corners), with a white edge so it reads on any table.
 */
export const LockBadge = ({ className = '', small = false, ...rest }: { className?: string; small?: boolean } & React.HTMLAttributes<HTMLSpanElement>) => (
    <span
        {...rest}
        className={`absolute flex items-center justify-center rounded-full bg-red-700 text-white ring-[1.5px] ring-white shadow-sm ${small ? 'w-4 h-4' : 'w-5 h-5'} ${className}`}
    >
        <Lock aria-hidden className={small ? 'w-2.5 h-2.5' : 'w-3 h-3'} strokeWidth={2.75} />
    </span>
);
