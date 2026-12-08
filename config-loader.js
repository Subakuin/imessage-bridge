const fs = require("fs");
const path = require("path");

const PROFILE_NAME_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;
const SUPPORTED_PROVIDER_TYPES = new Set([
  "ollama",
  "openai-compatible",
  "qianfan"
]);

function readJsonFile(filePath, description) {
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (error) {
    if (error.code === "ENOENT") {
      throw new Error(`${description}不存在：${filePath}`);
    }
    throw new Error(`无法读取${description}：${error.message}`);
  }

  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      throw new Error("根节点必须是 JSON 对象");
    }
    return value;
  } catch (error) {
    throw new Error(`${description}不是有效 JSON：${error.message}`);
  }
}

function normalizeProfileName(value) {
  const profileName = String(value || "ollama").trim().toLowerCase();
  if (!PROFILE_NAME_PATTERN.test(profileName)) {
    throw new Error(
      `模型配置名无效：${profileName || "<empty>"}；仅允许小写字母、数字、连字符和下划线`
    );
  }
  return profileName;
}

function loadRuntimeConfig(profileName, options = {}) {
  const configRoot = path.resolve(
    options.configRoot || path.join(__dirname, "config")
  );
  const normalizedProfileName = normalizeProfileName(profileName);
  const appPath = path.join(configRoot, "app.json");
  const providerPath = path.join(
    configRoot,
    "providers",
    `${normalizedProfileName}.json`
  );
  const app = readJsonFile(appPath, "应用配置文件");
  const provider = readJsonFile(providerPath, "模型配置文件");
  const providerType = String(provider.type || "").trim().toLowerCase();

  if (!SUPPORTED_PROVIDER_TYPES.has(providerType)) {
    throw new Error(
      `模型配置 ${normalizedProfileName} 的 type 无效：${providerType || "<empty>"}`
    );
  }

  return {
    configRoot,
    profileName: normalizedProfileName,
    appPath,
    providerPath,
    app,
    provider: {
      ...provider,
      type: providerType
    }
  };
}

function loadProviderConfig(profileName, options = {}) {
  const configRoot = path.resolve(
    options.configRoot || path.join(__dirname, "config")
  );
  const normalizedProfileName = normalizeProfileName(profileName);
  const providerPath = path.join(
    configRoot,
    "providers",
    `${normalizedProfileName}.json`
  );
  const provider = readJsonFile(providerPath, "模型配置文件");
  const providerType = String(provider.type || "").trim().toLowerCase();

  if (!SUPPORTED_PROVIDER_TYPES.has(providerType)) {
    throw new Error(
      `模型配置 ${normalizedProfileName} 的 type 无效：${providerType || "<empty>"}`
    );
  }

  return {
    configRoot,
    profileName: normalizedProfileName,
    providerPath,
    provider: {
      ...provider,
      type: providerType
    }
  };
}

module.exports = {
  loadProviderConfig,
  loadRuntimeConfig,
  normalizeProfileName,
  readJsonFile
};
