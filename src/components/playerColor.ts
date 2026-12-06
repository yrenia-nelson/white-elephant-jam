/**
 * Each player's colour, by their place in the player list (the same for everyone, all game). Avatars
 * are drawn in these, so none of them is a skin tone (no oranges, browns or beiges). Bright candy
 * colours (like a bag of jelly beans), so the figures pop off the table, in the dark theme too.
 */
const PLAYER_COLORS = ["#ff4d6d", "#3aa8ff", "#4cd964", "#a66bff", "#ffcf33", "#1fd1c1", "#ff6fcf", "#7b8bff"];

export const playerColor = (index: number) => PLAYER_COLORS[((index % PLAYER_COLORS.length) + PLAYER_COLORS.length) % PLAYER_COLORS.length];
