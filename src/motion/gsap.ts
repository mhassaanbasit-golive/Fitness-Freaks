import gsap from 'gsap';
import { Flip } from 'gsap/Flip';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { SplitText } from 'gsap/SplitText';
import { readUIPrefs } from '../lib/prefs';

gsap.registerPlugin(ScrollTrigger, Flip, SplitText);

export { gsap, Flip, ScrollTrigger, SplitText };

export function shouldReduceMotion(): boolean {
  if (typeof window === 'undefined') return false;
  const media = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  return media || readUIPrefs().reduceMotion;
}
