let loading: Promise<void> | undefined;

/** OpenFields needs the parent-page script before its frame handshake. */
export function loadCardcom3ds(): Promise<void> {
  if (loading) return loading;
  loading = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://secure.cardcom.solutions/External/OpenFields/3DS.js';

    const fail = () => {
      clearTimeout(timeout);
      script.remove();
      reject(new Error('CardCom 3DS failed to load'));
    };
    const timeout = setTimeout(fail, 12000);

    script.onload = () => {
      clearTimeout(timeout);
      resolve();
    };
    script.onerror = fail;
    document.head.append(script);
  }).catch(error => {
    loading = undefined;
    throw error;
  });
  return loading;
}
