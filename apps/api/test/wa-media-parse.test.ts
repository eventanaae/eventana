import { describe, it, expect } from 'vitest';
import { parseInbound } from '../src/integrations/whatsapp.js';
import { visionMime } from '../src/integrations/waMedia.js';

const wrap = (m: Record<string, unknown>) => ({ entry: [{ changes: [{ value: { messages: [{ from: '971500000000', id: 'wamid.X', timestamp: '1700000000', ...m }] } }] }] });

describe('inbound media', () => {
  it('keeps the photo id and caption', () => {
    const [msg] = parseInbound(wrap({ type: 'image', image: { id: 'MEDIA1', mime_type: 'image/jpeg', caption: 'paid' } }));
    expect(msg!.text).toBe('[photo] paid');
    expect(msg!.media).toEqual({ id: 'MEDIA1', kind: 'image', mime: 'image/jpeg', caption: 'paid' });
  });
  it('plain text has no media', () => {
    const [msg] = parseInbound(wrap({ type: 'text', text: { body: 'hi' } }));
    expect(msg!.media).toBeNull();
  });
  it('vision mime', () => {
    expect(visionMime('image/jpeg')).toBe('image/jpeg');
    // Owner, 12 Dec: PDF invoices are read too (sent to the model as a document).
    expect(visionMime('application/pdf')).toBe('application/pdf');
    expect(visionMime('application/zip')).toBeNull();
  });
});
