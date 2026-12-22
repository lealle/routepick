/** Return a drawing path and minutes, or null for the caller's straight-line fallback. */
export async function getRoutePath(origin, destination, mode = "WALKING") {
  try {
    const { Route } = await window.google.maps.importLibrary("routes");
    const { routes } = await Route.computeRoutes({
      origin, destination, travelMode: mode, fields: ["path", "durationMillis"],
    });
    const route = routes?.[0];
    if (!route?.path?.length) return null;
    return {
      path: route.path.map(point => ({
        lat: typeof point.lat === "function" ? point.lat() : point.lat,
        lng: typeof point.lng === "function" ? point.lng() : point.lng,
      })),
      durationMin: Math.round(route.durationMillis / 60000),
    };
  } catch {
    return null;
  }
}
