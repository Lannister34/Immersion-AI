export function otherCheckoutRefusal(foreign, instanceFile) {
  return [
    ...foreign.map(
      ({ name, cwd }) =>
        `${name} is already registered in PM2 from ${cwd ?? 'an unknown folder'}, not from this checkout.`,
    ),
    `Nothing was changed. To run this checkout beside it, set IMMERSION_INSTANCE and both ports in ${instanceFile}.`,
  ];
}
