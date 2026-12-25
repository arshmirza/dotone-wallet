const { withGradleProperties } = require("@expo/config-plugins");

module.exports = function withKotlinVersion(config) {
  return withGradleProperties(config, (config) => {
    const properties = config.modResults;
    const key = "android.kotlinVersion";
    const existing = properties.find(
      (item) => item.type === "property" && item.key === key
    );

    if (existing) {
      existing.value = "1.9.25";
    } else {
      properties.push({
        type: "property",
        key,
        value: "1.9.25",
      });
    }

    return config;
  });
};
