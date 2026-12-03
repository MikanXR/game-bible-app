import { describe, expect, it } from 'vitest';
import { expandBareUrls, playerEmbed, youTubeId } from './components/Markdown';

describe('youTubeId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/abcDEF12345', 'abcDEF12345'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/@someChannel', null],
    ['https://example.com/watch?v=dQw4w9WgXcQ', null],
  ])('%s', (url, id) => expect(youTubeId(url)).toBe(id));
});

describe('playerEmbed', () => {
  it('handles Spotify tracks, albums, playlists and intl links', () => {
    expect(playerEmbed('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC?si=x')).toEqual(
      { src: 'https://open.spotify.com/embed/track/4uLU6hMCjMI75M1A2tKUQC', height: 152, label: 'Spotify' });
    expect(playerEmbed('https://open.spotify.com/intl-pt/album/1ATL5GLyefJaxhQzSPVrLX')?.height).toBe(352);
    expect(playerEmbed('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')?.src).toContain('/embed/playlist/');
  });
  it('handles SoundCloud and Apple Music', () => {
    expect(playerEmbed('https://soundcloud.com/artist/track-name')?.src).toContain('w.soundcloud.com/player/?url=');
    expect(playerEmbed('https://music.apple.com/us/album/x/123?i=456')?.src).toBe('https://embed.music.apple.com/us/album/x/123?i=456');
  });
  it('ignores other links', () => {
    expect(playerEmbed('https://open.spotify.com/')).toBeNull();
    expect(playerEmbed('https://example.com/track/1')).toBeNull();
  });
});

describe('expandBareUrls', () => {
  it('embeds audio and video files', () => {
    expect(expandBareUrls('https://x.com/theme.mp3', false)).toContain('data-audio="https://x.com/theme.mp3"');
    expect(expandBareUrls('https://x.com/clip.m4a?dl=1', false)).toContain('data-audio=');
    expect(expandBareUrls('https://x.com/clip.mp4', false)).toContain('data-video=');
    expect(expandBareUrls('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', false)).toContain('data-player=');
  });

  it('embeds YouTube and image URLs alone on a line', () => {
    const out = expandBareUrls('Intro\nhttps://youtu.be/dQw4w9WgXcQ\nhttps://x.com/a.png\nsee https://x.com/a.png inline', false);
    expect(out).toContain('data-yt="dQw4w9WgXcQ"');
    expect(out).toContain('data-img="https://x.com/a.png"');
    expect(out).toContain('see https://x.com/a.png inline');
  });
  it('only tries unknown links as images on boards', () => {
    expect(expandBareUrls('https://example.com/page', false)).toBe('https://example.com/page');
    expect(expandBareUrls('https://example.com/page', true)).toContain('data-img=');
  });
  it('leaves code blocks alone', () => {
    expect(expandBareUrls('```\nhttps://youtu.be/dQw4w9WgXcQ\n```', false)).not.toContain('data-yt');
  });
  it('escapes attribute values', () => {
    expect(expandBareUrls('https://x.com/a.png?"onload=1', false)).not.toContain('"onload');
  });
});
