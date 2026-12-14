export type AppRoute =
  | { mode: 'landing'; path: '/' }
  | { mode: 'host'; path: '/host' }
  | { mode: 'join'; path: string; roomId?: string; joinSecret?: string };

export function parseAppRoute(pathname: string, search = ''): AppRoute {
  const cleanPath = (pathname || '/').replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(search);
  const queryRoom = params.get('room')?.trim().toUpperCase() || undefined;
  const queryToken = params.get('t')?.trim() || undefined;

  if (cleanPath === '/join') {
    return {
      mode: 'join',
      path: cleanPath,
      roomId: queryRoom,
      joinSecret: queryToken,
    };
  }

  const remoteMatch = /^\/remote\/([^/]+)$/i.exec(cleanPath);
  if (remoteMatch) {
    return {
      mode: 'join',
      path: cleanPath,
      roomId: decodeURIComponent(remoteMatch[1]!).trim().toUpperCase(),
      joinSecret: queryToken,
    };
  }

  if (cleanPath === '/' && queryRoom) {
    return {
      mode: 'join',
      path: '/join',
      roomId: queryRoom,
      joinSecret: queryToken,
    };
  }

  if (cleanPath === '/host') {
    return {
      mode: 'host',
      path: '/host',
    };
  }

  return {
    mode: 'landing',
    path: '/',
  };
}

export function getCurrentAppRoute(): AppRoute {
  if (typeof window === 'undefined') {
    return { mode: 'landing', path: '/' };
  }
  return parseAppRoute(window.location.pathname, window.location.search);
}

const routeListeners = new Set<(route: AppRoute) => void>();

export function navigateTo(path: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  window.history.pushState({}, '', path);
  const nextRoute = getCurrentAppRoute();
  for (const listener of routeListeners) {
    listener(nextRoute);
  }
}

export function subscribeAppRoute(cb: (route: AppRoute) => void): () => void {
  routeListeners.add(cb);
  if (typeof window === 'undefined') {
    return () => {
      routeListeners.delete(cb);
    };
  }

  const handlePopState = () => {
    cb(getCurrentAppRoute());
  };
  window.addEventListener('popstate', handlePopState);

  return () => {
    routeListeners.delete(cb);
    window.removeEventListener('popstate', handlePopState);
  };
}
