// An area's data as phones get it: without the parts only the builds read, and the hourly charts' data,
// which is in a small file per resort, fetched when it's opened (scripts/build.mjs).
export function forPhones(data) {
  const { ensemble, ...rest } = data;
  return {
    ...rest,
    resorts: data.resorts.map(({ forecastLog, forecast, ...r }) => {
      if (!forecast) return { ...r, forecast };
      const { next72By, method, hours, ...shown } = forecast;
      return { ...r, forecast: shown };
    }),
  };
}
