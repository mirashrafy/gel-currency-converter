const API_URL = "https://api.tbcbank.ge/v1/exchange-rates/nbg?currency=USD,EUR";
const API_KEY = "kUl2nsDeKayfyHzz4VpoAAHnuMssttE5";

const STORAGE_KEYS = {
  rates: "currency-exchange:rates:v1",
  state: "currency-exchange:state:v1",
};

const DEFAULT_STATE = {
  amount: "100",
  fromCurrency: "USD",
  toCurrency: "GEL",
  resultText: "-",
  resultLabel: "Converted amount",
  convertedPreview: "-",
};

const amountInput = document.querySelector("#amount");
const fromCurrency = document.querySelector("#fromCurrency");
const toCurrency = document.querySelector("#toCurrency");
const convertedPreview = document.querySelector("#convertedPreview");
const rateText = document.querySelector("#rateText");
const result = document.querySelector("#result");
const resultLabel = document.querySelector("#resultLabel");
const status = document.querySelector("#status");
const swapButton = document.querySelector("#swap");
const syncBadge = document.querySelector("#syncBadge");

let gelRates = { GEL: 1 };
let activeRateSource = "loading";
let latestRateTimestamp = null;

function formatMoney(value, currency) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function formatSyncTime(timestamp) {
  if (!timestamp) return "unknown time";

  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(timestamp));
}

function readJson(key) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : null;
  } catch (error) {
    console.warn(`Unable to read ${key} from localStorage`, error);
    return null;
  }
}

function writeJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    console.warn(`Unable to write ${key} to localStorage`, error);
  }
}

function setStatus(message, type = "info") {
  status.textContent = message;
  status.classList.toggle("error", type === "error");
  status.classList.toggle("warning", type === "warning");
}

function setSyncBadge(message, type = "live") {
  syncBadge.textContent = message;
  syncBadge.className = `sync-badge ${type === "live" ? "" : type}`.trim();
}

function setRateText() {
  if (!gelRates.USD || !gelRates.EUR) {
    rateText.textContent = "Unavailable";
    return;
  }

  rateText.textContent = `USD ${gelRates.USD.toFixed(4)} / EUR ${gelRates.EUR.toFixed(4)}`;
}

function isValidRates(rates) {
  return Boolean(
    rates &&
      rates.GEL === 1 &&
      Number.isFinite(rates.USD) &&
      rates.USD > 0 &&
      Number.isFinite(rates.EUR) &&
      rates.EUR > 0,
  );
}

function readRates(payload) {
  const rates = Array.isArray(payload)
    ? payload
    : payload?.rates || payload?.data || payload?.result || [];

  if (!Array.isArray(rates) || rates.length === 0) {
    throw new Error("TBC returned an empty exchange-rate response");
  }

  const mappedRates = rates.reduce(
    (currentRates, rate) => {
      const code = rate.currency || rate.ccy || rate.code;
      const value = Number(rate.value ?? rate.rate ?? rate.sell ?? rate.buy);

      if (code && Number.isFinite(value) && value > 0) {
        currentRates[code.toUpperCase()] = value;
      }

      return currentRates;
    },
    { GEL: 1 },
  );

  if (!isValidRates(mappedRates)) {
    throw new Error("TBC returned incomplete or invalid USD/EUR rates");
  }

  return mappedRates;
}

function saveAppState() {
  writeJson(STORAGE_KEYS.state, {
    amount: amountInput.value,
    fromCurrency: fromCurrency.value,
    toCurrency: toCurrency.value,
    resultText: result.textContent,
    resultLabel: resultLabel.textContent,
    convertedPreview: convertedPreview.value,
  });
}

function restoreAppState() {
  const savedState = { ...DEFAULT_STATE, ...(readJson(STORAGE_KEYS.state) || {}) };

  amountInput.value = savedState.amount;
  fromCurrency.value = savedState.fromCurrency;
  toCurrency.value = savedState.toCurrency;
  result.textContent = savedState.resultText;
  resultLabel.textContent = savedState.resultLabel;
  convertedPreview.value = savedState.convertedPreview;
}

function saveRates(rates, fetchedAt = Date.now()) {
  writeJson(STORAGE_KEYS.rates, {
    rates,
    fetchedAt,
  });
}

function loadCachedRates() {
  const cached = readJson(STORAGE_KEYS.rates);

  if (!cached || !isValidRates(cached.rates)) {
    return null;
  }

  return cached;
}

function applyRates(rates, options = {}) {
  const { source = "live", fetchedAt = Date.now(), reason = "" } = options;

  gelRates = rates;
  activeRateSource = source;
  latestRateTimestamp = fetchedAt;
  setRateText();
  updateConversion({ preserveStatus: true });

  if (source === "live") {
    setSyncBadge(`Live rates synced ${formatSyncTime(fetchedAt)}`, "live");
    setStatus("Rate loaded from TBC Bank official rates API.");
    return;
  }

  setSyncBadge(`Using cached rates from ${formatSyncTime(fetchedAt)}`, "cached");
  setStatus(reason || "You are viewing cached exchange rates because the latest rates could not be loaded.", "warning");
}

function showFirstSyncRequired() {
  gelRates = { GEL: 1 };
  activeRateSource = "missing";
  latestRateTimestamp = null;
  rateText.textContent = "First sync needed";
  result.textContent = "-";
  convertedPreview.value = "-";
  resultLabel.textContent = `${fromCurrency.value} to ${toCurrency.value}`;
  setSyncBadge("Internet needed for first sync", "error");
  setStatus("Connect to the internet once so the app can download official USD and EUR rates for offline use.", "error");
}

function useCachedRates(reason) {
  const cached = loadCachedRates();

  if (cached) {
    applyRates(cached.rates, {
      source: "cached",
      fetchedAt: cached.fetchedAt,
      reason,
    });
    return true;
  }

  showFirstSyncRequired();
  return false;
}

function updateConversion(options = {}) {
  const { preserveStatus = false } = options;
  const amount = Number(amountInput.value);
  const from = fromCurrency.value;
  const to = toCurrency.value;

  if (!isValidRates(gelRates)) {
    result.textContent = "-";
    convertedPreview.value = "-";
    resultLabel.textContent = `${from} to ${to}`;
    saveAppState();
    return;
  }

  if (!Number.isFinite(amount) || amount < 0) {
    result.textContent = "-";
    convertedPreview.value = "-";
    resultLabel.textContent = `${from} to ${to}`;
    setStatus("Enter a valid positive amount.", "error");
    saveAppState();
    return;
  }

  const amountInGel = amount * gelRates[from];
  const converted = amountInGel / gelRates[to];
  const formatted = formatMoney(converted, to);

  resultLabel.textContent = `${from} to ${to}`;
  result.textContent = formatted;
  convertedPreview.value = formatted;

  if (!preserveStatus) {
    if (activeRateSource === "cached") {
      setStatus(`Converted with cached rates from ${formatSyncTime(latestRateTimestamp)}.`, "warning");
    } else {
      setStatus("Rate loaded from TBC Bank official rates API.");
    }
  }

  saveAppState();
}

async function fetchRates(options = {}) {
  const { background = false } = options;

  if (!navigator.onLine) {
    useCachedRates("You are offline. The app is using the last saved exchange rates.");
    return;
  }

  if (!background) {
    setSyncBadge("Syncing rates", "live");
    setStatus("Fetching latest official USD and EUR rates from TBC Bank.");
  }

  try {
    const response = await fetch(API_URL, {
      cache: "no-store",
      headers: {
        apikey: API_KEY,
        Accept: "application/json",
      },
    });

    if (!response.ok) {
      throw new Error(`TBC API returned ${response.status}`);
    }

    const payload = await response.json();
    const rates = readRates(payload);
    const fetchedAt = Date.now();

    saveRates(rates, fetchedAt);
    applyRates(rates, { source: "live", fetchedAt });
  } catch (error) {
    console.error("Rate refresh failed", error);
    useCachedRates(`${error.message}. Showing the last saved exchange rates instead.`);
  }
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("service-worker.js")
      .then((registration) => {
        if (registration.waiting) {
          registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }

        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) return;

          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              newWorker.postMessage({ type: "SKIP_WAITING" });
            }
          });
        });
      })
      .catch((error) => {
        console.warn("Service worker registration failed", error);
      });
  });

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (sessionStorage.getItem("currency-exchange:reloaded-for-sw") === "true") {
      return;
    }

    sessionStorage.setItem("currency-exchange:reloaded-for-sw", "true");
    window.location.reload();
  });
}

amountInput.addEventListener("input", () => updateConversion());
fromCurrency.addEventListener("change", () => updateConversion());
toCurrency.addEventListener("change", () => updateConversion());
swapButton.addEventListener("click", () => {
  const previousFrom = fromCurrency.value;
  fromCurrency.value = toCurrency.value;
  toCurrency.value = previousFrom;
  updateConversion();
});

window.addEventListener("online", () => {
  setSyncBadge("Back online, refreshing", "live");
  fetchRates({ background: true });
});

window.addEventListener("offline", () => {
  useCachedRates("You are offline. The app is using the last saved exchange rates.");
});

restoreAppState();
registerServiceWorker();

const cachedRates = loadCachedRates();
if (cachedRates) {
  applyRates(cachedRates.rates, {
    source: "cached",
    fetchedAt: cachedRates.fetchedAt,
    reason: "Using saved rates while checking for a fresh update.",
  });
}

fetchRates({ background: Boolean(cachedRates) });
