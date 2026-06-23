/**
 * Generate realistic sample data for an ice cream production plant
 * with 2 lines and 72 hours of hourly data
 */
export function generateSampleData() {
  const generateLineData = (baseOutput, baseDowntime) => {
    const data = [];
    for (let i = 0; i < 72; i++) {
      const isDowntime = Math.random() < baseDowntime || (i % 24 === 0 && Math.random() < 0.1);
      const output = isDowntime ? 0 : Math.max(baseOutput - 50 + Math.random() * 100, 0);

      data.push({
        hour: i,
        output: Math.round(output),
        status: isDowntime ? "down" : "running",
      });
    }
    return data;
  };

  return {
    plant: "North American Ice Cream Facility",
    lines: [
      {
        id: "line_1",
        name: "Carton Packer & Filler - Line 1",
        hourlyData: generateLineData(500, 0.05),
      },
      {
        id: "line_2",
        name: "Carton Packer & Filler - Line 2",
        hourlyData: generateLineData(480, 0.08),
      },
    ],
  };
}
