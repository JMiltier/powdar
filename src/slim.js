// An area's data as phones get it: without the parts only the builds read (scripts/build.mjs).
export function forPhones(data) {
  const { ensemble, ...rest } = data;
  return {
    ...rest,
    resorts: data.resorts.map(({ forecastLog, forecast, ...r }) => {
      if (!forecast) return { ...r, forecast };
      const { next72By, method, ...shown } = forecast;
      return { ...r, forecast: shown };
    }),
  };
}
