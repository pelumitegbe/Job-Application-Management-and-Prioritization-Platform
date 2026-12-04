import { cn } from '@/lib/utils';

// Restrained, desaturated pairs (text on background >= 7:1). The colour is chosen
// from the company name, so a company keeps the same monogram everywhere.
const PALETTE = [
  'bg-[#e8eef7] text-[#1f3a63]',
  'bg-[#e6f2ee] text-[#18443a]',
  'bg-[#f4ece1] text-[#5c3b14]',
  'bg-[#f1e8ee] text-[#5a2647]',
  'bg-[#ebe9f5] text-[#352c6b]',
  'bg-[#e9f0e4] text-[#2f4a1f]',
  'bg-[#f5e9e6] text-[#6a2a1f]',
  'bg-[#e7eef0] text-[#1e4550]',
];

function hash(text) {
  let h = 0;
  for (const char of text) h = (h * 31 + char.charCodeAt(0)) >>> 0;
  return h;
}

/** "Northwind Analytics" -> "NA"; "Hooli" -> "HO". */
export function monogramLetters(name = '') {
  const words = name.trim().split(/[\s\-_.&/]+/).filter(Boolean);
  if (!words.length) return '?';
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

/** Square company monogram, decorative (the company name is always shown next to it). */
export default function CompanyMonogram({ name, size = 'md', className }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center rounded-[7px] font-semibold tracking-[-0.02em]',
        size === 'sm' ? 'size-7 text-[10.5px]' : 'size-9 text-[12px]',
        PALETTE[hash(name.trim().toLowerCase()) % PALETTE.length],
        className
      )}
      aria-hidden="true"
    >
      {monogramLetters(name)}
    </span>
  );
}
