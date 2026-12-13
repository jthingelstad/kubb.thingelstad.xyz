// Independent sort-key ranges, with bounded parallelism for loading related rows.
export async function groups(store, pk, ...prefixes) {
  return (
    await Promise.all(prefixes.map((prefix) => store.query(pk, prefix)))
  ).flat();
}

export async function batches(rows, load, size = 12) {
  const out = [];
  for (let i = 0; i < rows.length; i += size)
    out.push(...(await Promise.all(rows.slice(i, i + size).map(load))));
  return out;
}
