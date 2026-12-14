import { describe, expect, it } from 'vitest';
import { parseAppRoute } from './appRoute';

describe('parseAppRoute', () => {
  it('parses landing, host, and guest join routes with query or path params', () => {
    expect(parseAppRoute('/')).toEqual({ mode: 'landing', path: '/' });
    expect(parseAppRoute('/unknown')).toEqual({ mode: 'landing', path: '/' });
    expect(parseAppRoute('/host')).toEqual({ mode: 'host', path: '/host' });
    expect(parseAppRoute('/', '?room=k7m9p2x4&t=secret123')).toEqual({
      mode: 'join',
      path: '/join',
      roomId: 'K7M9P2X4',
      joinSecret: 'secret123',
    });
    expect(parseAppRoute('/join', '?room=k7m9p2x4&t=secret123')).toEqual({
      mode: 'join',
      path: '/join',
      roomId: 'K7M9P2X4',
      joinSecret: 'secret123',
    });
    expect(parseAppRoute('/remote/ab12cd34', '?t=tok')).toEqual({
      mode: 'join',
      path: '/remote/ab12cd34',
      roomId: 'AB12CD34',
      joinSecret: 'tok',
    });
  });
});
