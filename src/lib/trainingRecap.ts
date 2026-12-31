/* ───── /recap page config ───────────────────────────────────────
   Everything that changes after the live training is in this file.

   1. Upload the recording as an UNLISTED YouTube or Vimeo video.
      (A Zoom cloud recording link will not play inside our page.)
   2. Paste the normal share link into RECAP_VIDEO_URL.
   3. Optional: add the minute each part starts to RECAP_TOPICS.

   While RECAP_VIDEO_URL is empty the page shows a short "being
   uploaded" note where the video goes. The rest of the page works.
──────────────────────────────────────────────────────────────────── */
export const RECAP_VIDEO_URL = '';

export const RECAP_DATE = 'Monday, January 4, 2027';

export interface RecapTopic { title: string; body: string; at?: string; }
export const RECAP_TOPICS: readonly RecapTopic[] = [
  { title: 'Picking The Product',  body: 'How Travis finds products people already search for.' },
  { title: 'Launching It',         body: 'The launch playbook he uses, step by step.' },
  { title: 'What Trips People Up', body: 'The mistakes new sellers make most, and how to avoid them.' },
];

/* Application form for people who watched the training. It scores the
   answers and sends each person to the right booking calendar. */
export const RECAP_FORM_ID = 'bNG7hZBD';

/** "1:12:30" or "12:30" to seconds. */
export function toSeconds(at: string): number {
  return at.split(':').reduce((total, part) => total * 60 + (Number(part) || 0), 0);
}

/** Turns a YouTube or Vimeo share link into its embed address. */
export function toEmbedUrl(url: string, startAt = 0): string | null {
  const u = url.trim();
  if (!u) return null;
  const yt = u.match(/(?:youtu\.be\/|youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})/);
  if (yt) return `https://www.youtube.com/embed/${yt[1]}?modestbranding=1&rel=0${startAt ? `&start=${startAt}&autoplay=1` : ''}`;
  // Unlisted Vimeo links carry a second code: vimeo.com/123456789/abcdef1234
  const vm = u.match(/vimeo\.com\/(?:video\/)?(\d+)(?:\/([0-9a-f]+)|\?h=([0-9a-f]+))?/);
  if (vm) {
    const h = vm[2] || vm[3];
    return `https://player.vimeo.com/video/${vm[1]}${h ? `?h=${h}` : ''}${startAt ? `#t=${startAt}s` : ''}`;
  }
  return null;
}
