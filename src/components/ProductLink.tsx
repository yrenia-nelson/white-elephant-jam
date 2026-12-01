import { useState, type ReactNode } from 'react';
import { Link2, X } from 'lucide-react';
import { photoSrc } from '../../shared/product';

/** A product photo shown through our server; falls back to `fallback` if the shop's photo won't load. */
export const ProductPhoto = ({ photo, alt, className, fallback = null }: { photo: string; alt: string; className?: string; fallback?: ReactNode }) => {
    const [failedFor, setFailedFor] = useState<string | null>(null);
    if (failedFor === photo) return <>{fallback}</>;
    return (
        <img
            src={photoSrc(photo)}
            alt={alt}
            referrerPolicy="no-referrer"
            loading="lazy"
            className={className}
            onError={() => setFailedFor(photo)}
        />
    );
};

const hostOf = (link: string) => {
    try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return link; }
};

/**
 * The shop link for your gift: paste it and we fetch the product's name and photo from the shop's
 * page. `status` says how that went ("looking" until the shop answers).
 */
export const ProductLinkField = ({ link, onChange, photo, status, disabled }: {
    link: string;
    onChange: (link: string) => void;
    photo: string;
    status: 'none' | 'looking' | 'found' | 'nothing';
    disabled: boolean;
}) => (
    <div className="space-y-2">
        <label htmlFor="gift-link" className="flex items-center gap-1.5 text-xs font-bold text-gray-600">
            <Link2 className="w-3.5 h-3.5" aria-hidden /> Paste a shop link
        </label>
        <div className="relative">
            <input
                id="gift-link"
                data-testid="gift-link"
                type="url"
                inputMode="url"
                className="input-field pr-9 text-sm disabled:bg-gray-100 disabled:text-gray-500"
                placeholder="https://www.amazon.com/…"
                value={link}
                maxLength={600}
                disabled={disabled}
                onChange={e => onChange(e.target.value)}
                aria-describedby="gift-link-why"
            />
            {link && !disabled && (
                <button type="button" aria-label="Remove the link" onClick={() => onChange('')} className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-500 hover:text-gray-800">
                    <X className="w-4 h-4" />
                </button>
            )}
        </div>
        {status === 'none' && <p id="gift-link-why" className="text-xs text-gray-500">We fill in the name and photo, and the winner sees exactly what it is. No link? Type it below.</p>}
        {status === 'looking' && <p data-testid="gift-link-status" role="status" className="text-xs text-gray-600">Looking up the product on {hostOf(link)}…</p>}
        {status === 'nothing' && (
            <p data-testid="gift-link-status" role="status" className="text-xs text-gray-600">
                {hostOf(link)} didn't share a photo with us. The link is still saved, so the winner can see the product.
            </p>
        )}
        {status === 'found' && photo && (
            <div data-testid="gift-link-preview" className="flex items-center gap-3">
                <ProductPhoto photo={photo} alt="" className="w-14 h-14 rounded-lg object-contain bg-white border border-gray-200" />
                <p className="text-xs text-gray-600">Photo from {hostOf(link)}. Everyone sees it once your gift is opened.</p>
            </div>
        )}
    </div>
);
