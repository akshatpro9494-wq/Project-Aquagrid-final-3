import en from './en.json';
import hi from './hi.json';

export type Language = 'en' | 'hi';

export type TranslationDictionary = typeof en;

const dictionaries: Record<Language, TranslationDictionary> = {
  en,
  hi,
};

export function getDictionary(language: Language): TranslationDictionary {
  return dictionaries[language] ?? en;
}

export function localize(text: { en: string; hi: string }, language: Language): string {
  return text[language] ?? text.en;
}

