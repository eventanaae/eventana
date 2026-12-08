/** Owner, 8 Dec: every finished video reaches her on WhatsApp; she says «موافقة» or what to change. */
import { describe, it, expect } from 'vitest';
import { randomBytes } from 'node:crypto';
import { whatsappVideoUrl, submitVideo, decideVideo, listVideos, pendingVideosText } from '../src/domain/videoApproval.js';

describe('video approval', () => {
  it('asks Cloudinary for a light WhatsApp MP4', () => {
    expect(whatsappVideoUrl('https://res.cloudinary.com/eventana/video/upload/v1733650000/eventana/ad-videos/bow.mov'))
      .toBe('https://res.cloudinary.com/eventana/video/upload/q_auto:eco,w_720,vc_h264,ac_aac/eventana/ad-videos/bow.mp4');
    expect(whatsappVideoUrl('https://example.com/a.mp4')).toBe('https://example.com/a.mp4');
  });

  it('stores a video once, lists it as pending, and records her answer', async () => {
    const url = `https://res.cloudinary.com/x/video/upload/eventana/ad-videos/t-${randomBytes(4).toString('hex')}.mp4`;
    const a = await submitVideo({ title: 'ريل الفيونكة', url, by: 'Kafu' });
    const again = await submitVideo({ title: 'ريل الفيونكة', url, by: 'Kafu' });
    expect(again.id).toBe(a.id);
    expect(await pendingVideosText()).toContain(`${a.id}: «ريل الفيونكة» (Kafu)`);
    const v = await decideVideo(a.id, false, 'غيري الموسيقى');
    expect(v?.status).toBe('changes');
    expect(v?.notes).toBe('غيري الموسيقى');
    expect(await decideVideo(a.id, true)).toBeNull();
    expect((await listVideos('changes')).some((r) => r.id === a.id)).toBe(true);
  });
});
