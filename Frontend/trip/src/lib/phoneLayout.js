const query = globalThis.matchMedia?.('(max-width: 600px)');
export const phoneSize = () => query?.matches ?? false;
export const watchSize = (fn) => {
  query?.addEventListener('change', fn);
  return () => query?.removeEventListener('change', fn);
};

export const tripRange = (trip) => [trip?.startDate, trip?.endDate]
  .map(d => d?.slice(5, 10).replace('-', '.')).filter(Boolean).join(' - ');
