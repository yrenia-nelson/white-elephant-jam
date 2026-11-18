/**
 * Each player's colour, by their place in the player list (the same for everyone, all game). Avatars
 * are drawn in these, so none of them is a skin tone (no oranges, browns or beiges).
 */
const PLAYER_COLORS = ["#d42426", "#1d4e89", "#165b33", "#6b2d8f", "#4338ca", "#0f7c80", "#b8336a", "#4b5563"];

export const playerColor = (index: number) => PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
