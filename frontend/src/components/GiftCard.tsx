import React from 'react';
import { Gift } from '../types';

interface GiftCardProps {
    gift: Gift;
    onClick: () => void;
    canInteract: boolean;
    actionLabel?: string;
}

export const GiftCard: React.FC<GiftCardProps> = ({ gift, onClick, canInteract, actionLabel }) => {
    return (
        <div
            className={`
        border-2 rounded-xl p-4 flex flex-col items-center justify-center h-48 w-48 shadow-md transition-transform
        ${canInteract ? 'cursor-pointer hover:scale-105 ring-2 ring-offset-2 ring-blue-400' : 'opacity-80'}
        ${gift.isUnwrapped ? 'bg-white border-blue-200' : 'bg-red-500 border-red-600 text-white'}
      `}
            onClick={() => canInteract && onClick()}
        >
            {gift.isUnwrapped ? (
                <>
                    <span className="text-4xl mb-2">🎁</span>
                    <p className="font-bold text-center text-gray-800">{gift.description}</p>
                    <p className="text-xs text-gray-500 mt-2">Steals left: {gift.stealsLeft}</p>
                    {canInteract && actionLabel && (
                        <span className="mt-2 text-xs bg-blue-100 text-blue-800 px-2 py-1 rounded-full">
                            {actionLabel}
                        </span>
                    )}
                </>
            ) : (
                <>
                    <span className="text-5xl mb-2">❓</span>
                    <p className="font-bold">Wrapped Gift</p>
                    {canInteract && actionLabel && (
                        <span className="mt-2 text-xs bg-white text-red-600 px-2 py-1 rounded-full">
                            {actionLabel}
                        </span>
                    )}
                </>
            )}
        </div>
    );
};
