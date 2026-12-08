import { AppError } from '@/utils/AppError';

// Whole words only, so ordinary words that contain one of these are not rejected.
// Words that are innocent in another supported language (e.g. French "retard",
// Spanish "con") are deliberately left out.
const BLOCKED_WORDS = new Set([
  // English
  'fuck',
  'fucks',
  'fucked',
  'fucking',
  'fucker',
  'motherfucker',
  'shit',
  'shitty',
  'bullshit',
  'bitch',
  'bitches',
  'asshole',
  'assholes',
  'bastard',
  'cunt',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  // Portuguese
  'caralho',
  'foda',
  'fodase',
  'foder',
  'fodido',
  'puta',
  'putas',
  'merda',
  'cabrao',
  'paneleiro',
  'porra',
  'otario',
  // Spanish
  'mierda',
  'joder',
  'gilipollas',
  'cabron',
  'maricon',
  'pendejo',
  'hijoputa',
  // French
  'merde',
  'putain',
  'pute',
  'salope',
  'connard',
  'connasse',
  'encule',
  'niquer',
]);

const normalize = (text: string) =>
  text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/@/g, 'a').replace(/\$/g, 's');

export const containsOffensiveLanguage = (text: string): boolean =>
  normalize(text)
    .split(/[^a-z0-9]+/)
    .some((word) => BLOCKED_WORDS.has(word));

export const assertCleanText = (text?: string | null): void => {
  if (text && containsOffensiveLanguage(text)) {
    throw new AppError('Please remove offensive language and try again.', 422);
  }
};
