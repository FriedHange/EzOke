import { App } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';

export type AndroidBackHandler = () => boolean | Promise<boolean>;

export function registerAndroidBackHandler(handler: AndroidBackHandler): () => void {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return () => {};
  }

  let disposed = false;
  let listenerHandle: PluginListenerHandle | null = null;

  void App.addListener('backButton', async ({ canGoBack }) => {
    const handled = await handler();
    if (handled) {
      return;
    }
    if (canGoBack && typeof window !== 'undefined') {
      window.history.back();
      return;
    }
    void App.exitApp();
  }).then((handle) => {
    if (disposed) {
      void handle.remove();
    } else {
      listenerHandle = handle;
    }
  });

  return () => {
    disposed = true;
    if (listenerHandle) {
      void listenerHandle.remove();
      listenerHandle = null;
    }
  };
}
