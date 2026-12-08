const storageKey = 'umbrella.location';
const forecastLimit = 6;
const umbrellaThreshold = 40;
const byId = (id) => document.getElementById(id);
const refresh = byId('refresh');
const locate = byId('locate');
const settingsStatus = byId('settings-status');
const matches = byId('matches');
let locationToForecast = loadLocation();
let forecastRequest;
let locationRequest = 0;

function loadLocation() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (typeof saved?.name === 'string' && Number.isFinite(saved.latitude) &&
        Number.isFinite(saved.longitude) && Math.abs(saved.latitude) <= 90 &&
        Math.abs(saved.longitude) <= 180) {
      return saved;
    }
  } catch {
    // The settings remain available when storage is blocked or corrupted.
  }
  return null;
}

async function fetchJson(endpoint, parameters, signal) {
  const url = new URL(endpoint);
  url.search = new URLSearchParams(parameters);
  const response = await fetch(url, {
    cache: 'no-store',
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(12000)]) : AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error('Request failed');
  return response.json();
}

function renderHours(rows, timeZone) {
  const clock = new Intl.DateTimeFormat('ja-JP', {
    timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const cards = rows.map(({ time, probability, amount }) => {
    const card = document.createElement('li');
    const label = document.createElement('time');
    const chance = document.createElement('strong');
    const precipitation = document.createElement('span');
    label.dateTime = new Date(time * 1000).toISOString();
    label.textContent = clock.format(time * 1000) + 'まで';
    chance.textContent = Number.isFinite(probability) ? probability + '%' : '—';
    precipitation.textContent = Number.isFinite(amount) ? amount + ' mm' : '—';
    if (Number.isFinite(probability)) {
      card.style.setProperty('--rain-probability', probability + '%');
    }
    card.append(label, chance, precipitation);
    return card;
  });
  byId('hours').replaceChildren(...cards);
  byId('updated').textContent = '降水確率・降水量（地点の現地時刻）／' + clock.format(Date.now()) + ' 取得';
  byId('forecast').hidden = false;
}

async function updateForecast() {
  forecastRequest?.abort();
  const request = new AbortController();
  forecastRequest = request;
  const { name, latitude, longitude } = locationToForecast;
  const result = byId('result');
  const verdict = byId('verdict');
  const summary = byId('summary');
  delete result.dataset.tone;
  byId('place').textContent = name;
  byId('forecast').hidden = true;
  verdict.textContent = '予報を確認中…';
  summary.textContent = 'これから6時間の予報を取得しています。';
  refresh.hidden = false;
  refresh.disabled = true;

  try {
    const { hourly, timezone } = await fetchJson('https://api.open-meteo.com/v1/forecast', {
      latitude, longitude,
      hourly: 'precipitation_probability,precipitation',
      timezone: 'auto',
      timeformat: 'unixtime',
      forecast_hours: forecastLimit + 2,
    }, request.signal);
    if (request.signal.aborted) return;
    const now = Date.now() / 1000;
    const rows = hourly.time.map((time, index) => ({
      time, probability: hourly.precipitation_probability[index], amount: hourly.precipitation[index],
    })).filter(({ time }) => time > now).slice(0, forecastLimit);
    if (!rows.some(({ probability, amount }) => Number.isFinite(probability) || Number.isFinite(amount))) {
      throw new Error('Forecast unavailable');
    }
    renderHours(rows, timezone);
    const wet = rows.some(({ probability, amount }) => probability >= umbrellaThreshold || amount >= 0.1);
    const complete = rows.length === forecastLimit &&
      rows.every(({ probability, amount }) => Number.isFinite(probability) && Number.isFinite(amount));
    if (wet || complete) {
      result.dataset.tone = wet ? 'wet' : 'dry';
      verdict.textContent = wet ? '傘を持っていこう' : '傘なしで大丈夫そう';
      summary.textContent = wet
        ? '降水確率40%以上、または降水量0.1 mm以上の時間帯があります。'
        : 'この先6時間は、降水確率40%未満・降水量0.1 mm未満の予報です。';
    } else {
      verdict.textContent = '判断に必要な予報が不足しています';
      summary.textContent = '取得できた時間帯の予報を表示しています。';
    }
  } catch {
    if (request.signal.aborted) return;
    verdict.textContent = '予報を取得できませんでした';
    summary.textContent = '時間をおいて「予報を更新」を押してください。';
  } finally {
    if (forecastRequest === request) refresh.disabled = false;
  }
}

function saveLocation(location) {
  locationRequest += 1;
  locate.disabled = false;
  locationToForecast = location;
  matches.replaceChildren();
  try {
    localStorage.setItem(storageKey, JSON.stringify(location));
    settingsStatus.textContent = '地点をこのブラウザに保存しました。';
  } catch {
    settingsStatus.textContent = '地点を保存できませんでした。このページを開いている間は予報を確認できます。';
  }
  updateForecast();
}

async function searchLocations(input) {
  const [place, prefecture] = input.split(/[,，、]/, 2).map((part) => part.trim());
  if (!place) return [];
  const endsWithMunicipality = /[市区町村]$/.test(place);
  const variants = [place];
  if (endsWithMunicipality && place.length > 2) {
    variants.push(place.slice(0, -1));
  } else if (!endsWithMunicipality && /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]{2,}$/u.test(place)) {
    variants.push(place + '市');
  }
  const responses = await Promise.allSettled(variants.map((variant) =>
    fetchJson('https://geocoding-api.open-meteo.com/v1/search', {
      name: prefecture ? variant + ',' + prefecture : variant,
      language: 'ja', count: 100, countryCode: 'JP',
    })
  ));
  const results = responses.flatMap((response) =>
    response.status === 'fulfilled' ? response.value.results ?? [] : []
  );
  if (!results.length && responses.some((response) => response.status === 'rejected')) {
    throw new Error('Location search failed');
  }

  // Prefer administrative seats when a short name also matches several neighborhoods.
  const isAdministrativeSeat = ({ feature_code }) => /^PPL[AC]/.test(feature_code);
  results.sort((a, b) => Number(isAdministrativeSeat(b)) - Number(isAdministrativeSeat(a)));
  const places = new Map();
  const labelCounts = new Map();
  for (const { name, admin1, admin2, admin3, admin4, latitude, longitude } of results) {
    const label = [...new Set([name, admin1, admin2, admin3, admin4].filter(Boolean))].join('・');
    const coordinates = latitude.toFixed(3) + ', ' + longitude.toFixed(3);
    const key = JSON.stringify([label, coordinates]);
    if (places.has(key)) continue;
    places.set(key, { label, coordinates, latitude, longitude });
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  return Array.from(places.values(), ({ label, coordinates, latitude, longitude }) => ({
    name: labelCounts.get(label) > 1 ? label + '（' + coordinates + '）' : label,
    latitude,
    longitude,
  }));
}

byId('search').addEventListener('submit', async (event) => {
  event.preventDefault();
  const name = byId('city').value.trim();
  const request = ++locationRequest;
  locate.disabled = false;
  matches.replaceChildren();
  if (!name) {
    settingsStatus.textContent = '市区町村名を入力してください。';
    return;
  }
  settingsStatus.textContent = '地点を検索しています…';
  try {
    const results = await searchLocations(name);
    if (request !== locationRequest) return;
    settingsStatus.textContent = results.length
      ? '候補 ' + results.length + ' 件。予報を見る地点を選んでください。'
      : '地点が見つかりませんでした。別の地名で検索するか、現在地を使ってください。';
    for (const location of results) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = location.name;
      button.addEventListener('click', () => saveLocation(location));
      item.append(button);
      matches.append(item);
    }
  } catch {
    if (request === locationRequest) settingsStatus.textContent = '地点を検索できませんでした。時間をおいて再検索してください。';
  }
});

locate.addEventListener('click', () => {
  if (!navigator.geolocation) {
    settingsStatus.textContent = '現在地を取得できません。市区町村名で検索してください。';
    return;
  }
  const request = ++locationRequest;
  matches.replaceChildren();
  locate.disabled = true;
  settingsStatus.textContent = '現在地を取得しています…';
  navigator.geolocation.getCurrentPosition(({ coords }) => {
    if (request !== locationRequest) return;
    saveLocation({
      name: '保存した現在地',
      latitude: Number(coords.latitude.toFixed(3)),
      longitude: Number(coords.longitude.toFixed(3)),
    });
  }, () => {
    if (request !== locationRequest) return;
    locate.disabled = false;
    settingsStatus.textContent = '現在地を取得できませんでした。市区町村名で検索してください。';
  }, { timeout: 10000 });
});

refresh.addEventListener('click', updateForecast);
window.addEventListener('pageshow', (event) => {
  if (event.persisted && locationToForecast) updateForecast();
});
if (locationToForecast) updateForecast();
