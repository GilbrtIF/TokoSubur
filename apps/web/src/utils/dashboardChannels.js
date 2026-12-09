const CHANNELS = ['Offline', 'Tokopedia', 'TikTok Shop', 'Shopee'];

const revenueByChannel = (rows) => {
  const revenues = new Map(CHANNELS.map((name) => [name, 0]));
  for (const row of rows ?? []) {
    const name = CHANNELS.find((channel) => channel.toLowerCase() === String(row.kanal).trim().toLowerCase());
    if (name) revenues.set(name, revenues.get(name) + Number(row.revenue || 0));
  }
  return revenues;
};

export const buildDashboardChannels = (currentRows, previousRows) => {
  const current = revenueByChannel(currentRows);
  const previous = revenueByChannel(previousRows);
  const total = CHANNELS.reduce((sum, name) => sum + current.get(name), 0);
  const highest = Math.max(...CHANNELS.map((name) => current.get(name)));
  const highlighted = CHANNELS.find((name) => current.get(name) === highest);

  return CHANNELS.map((name) => {
    const revenue = current.get(name);
    const previousRevenue = previous.get(name);
    return {
      name,
      revenue,
      growthPercent: previousRevenue > 0 ? ((revenue - previousRevenue) / previousRevenue) * 100 : null,
      share: total > 0 ? Math.max(0, Math.min(100, revenue / total * 100)) : 0,
      highlighted: name === highlighted,
    };
  });
};
