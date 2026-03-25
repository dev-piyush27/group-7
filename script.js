import { predict, symbolMap } from './predict.js';

const TOKENS = Object.keys(symbolMap);
const CACHE_KEY = "marketDataCache";

async function getTokenData() {
    const cachedData = JSON.parse(localStorage.getItem(CACHE_KEY));
    const now = Date.now();
    const DELAY_MS = 5 * 60 * 1000;
    
    if (cachedData && (now - cachedData.lastUpdated < DELAY_MS)) {
        return cachedData.data;
    }
    
    try {
        const fsyms = Object.values(symbolMap).join(',');
        const url = `https://min-api.cryptocompare.com/data/pricemultifull?fsyms=${fsyms}&tsyms=USD`;
        const response = await fetch(url);
        const raw = await response.json();
        
        const data = [];
        
        for (const [coinId, symbol] of Object.entries(symbolMap)) {
            if (raw.RAW && raw.RAW[symbol] && raw.RAW[symbol].USD) {
                const coinData = raw.RAW[symbol].USD;
                data.push({
                    id: coinId,
                    symbol: symbol.toLowerCase(),
                    name: coinId.charAt(0).toUpperCase() + coinId.slice(1).replace("-", " "),
                    image: `https://www.cryptocompare.com${coinData.IMAGEURL}`,
                    current_price: coinData.PRICE,
                    market_cap: coinData.MKTCAP,
                    total_volume: coinData.VOLUME24HOURTO,
                    price_change_percentage_24h: coinData.CHANGEPCT24HOUR,
                    ath_change_percentage: coinData.CHANGEPCT24HOUR 
                });
            }
        }
        
        data.sort((a, b) => b.market_cap - a.market_cap);
        data.forEach((d, i) => d.market_cap_rank = i + 1);

        localStorage.setItem(CACHE_KEY, JSON.stringify({ lastUpdated: now, data: data }));
        return data;
    } catch (error) {
        console.error(`Error fetching Market Data:`, error);
        return cachedData ? cachedData.data : null;
    }
}

function formatCash(n) {
    if (n < 1e3) return n;
    if (n >= 1e3 && n < 1e6) return +(n / 1e3).toFixed(1) + "K";
    if (n >= 1e6 && n < 1e9) return +(n / 1e6).toFixed(1) + "M";
    if (n >= 1e9 && n < 1e12) return +(n / 1e9).toFixed(1) + "B";
    if (n >= 1e12) return +(n / 1e12).toFixed(1) + "T";
}

function tableAppend(data) {
    const tBody = document.querySelector("tbody");
    tBody.innerHTML = ""; 
    data.forEach(token => {
        const change24h = Number(token.price_change_percentage_24h) || 0;
        const changeColor = change24h >= 0 ? 'var(--c-color-green)' : 'var(--c-color-red)';
        const row = document.createElement("tr");
        row.innerHTML = `
            <td>${token.market_cap_rank || "N/A"}</td>
            <td>
                <img src="${token.image}" alt="${token.name}">
                ${token.name}
                (${token.symbol.toUpperCase()})
            </td>
            <td>$${Number(token.current_price || 0).toLocaleString("en-US", { maximumFractionDigits: 4 })}</td>
            <td style="color: ${changeColor}">${change24h >= 0 ? "+" : ""}${change24h.toFixed(2)}%</td>
            <td>$${formatCash(Number(token.market_cap || 0))}</td>
            <td>$${formatCash(Number(token.total_volume || 0))}</td>
        `;
        tBody.appendChild(row);
    });
}

async function marketForecastData() {
    const data = await getTokenData();
    if (data && Array.isArray(data)) tableAppend(data);
}

let priceChartInstance = null;
function createChart(canvas, probability, ohlcRows) {
    if (!Array.isArray(ohlcRows) || ohlcRows.length === 0) return null;

    const labels = [];
    const closeData = [];
    ohlcRows.forEach((row) => {
        const d = new Date(row.time);
        labels.push(`${d.getMonth() + 1}/${d.getDate()}`);
        closeData.push(row.close);
    });

    if (priceChartInstance) priceChartInstance.destroy();

    priceChartInstance = new Chart(canvas, {
        type: "line",
        data: {
            labels: labels,
            datasets: [{
                label: 'Price',
                data: closeData,
                borderWidth: 3,
                pointRadius: 0,
                pointHoverRadius: 5,
                fill: 'start',
                borderColor: probability >= 0.5 ? 'hsl(157, 80%, 55%)' : 'hsl(0, 80%, 55%)',
                backgroundColor: (context) => {
                    const { ctx, chartArea } = context.chart;
                    if (!chartArea) return 'hsla(157, 80%, 55%, 0.24)';
                    const gradient = ctx.createLinearGradient(0, chartArea.top, 0, chartArea.bottom);
                    if (probability >= 0.5) {
                        gradient.addColorStop(0, 'hsla(157, 80%, 55%, 0.45)');
                        gradient.addColorStop(1, 'hsla(157, 80%, 55%, 0)');
                    } else {
                        gradient.addColorStop(0, 'hsla(0, 80%, 55%, 0.45)');
                        gradient.addColorStop(1, 'hsla(0, 80%, 55%, 0)');
                    }
                    return gradient;
                },
                tension: 0.3,
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                y: { ticks: { color: 'hsl(0, 0%, 72%)' }, grid: { color: 'hsla(0, 0%, 72%, 0.14)' } },
                x: { ticks: { color: 'hsl(0, 0%, 72%)' }, grid: { color: 'hsla(0, 0%, 72%, 0.08)' } }
            }
        }
    });
    return priceChartInstance;
}

function searchToggleMob(searchFlag, searchToggle, header, searchInput) {
    if (searchToggle.style.display !== "none") {
        searchToggle.addEventListener("click", () => {
            searchFlag = !searchFlag;
            header.classList.toggle("head", searchFlag); 
            if (searchFlag) searchInput.focus();
        });
    }
}

function confidenceUpdater(probability, coin) {
    if (isNaN(probability) || probability === null || typeof probability === 'undefined') {
        console.warn(`Safety Triggered: Received NaN for ${coin}. Using 0.5 fallback.`);
        probability = 0.5;
    }
    const accent = document.querySelector(".chartContainer");
    const meterfill = document.querySelector(".chartSection .meter .fill");
    const confidenceTxt = document.querySelector(".confidenceTxt p");
    const predictTxt = document.querySelector(".confidenceTxt h2");
    const head = document.querySelector(".confidenceTxt h1");

    const formattedCoin = coin.charAt(0).toUpperCase() + coin.slice(1).replace("-", " ");
    head.textContent = `${formattedCoin} - Tomorrow's prediction`;
    
    let hue;
    if (probability >= 0.5) {
        predictTxt.innerHTML = '<img src="assets/triangle-up.svg" style="height: 64px; transform: scaleX(0.8) scaleY(1.5); vertical-align: middle;" alt="Up Arrow">UP';
        predictTxt.style.color = "var(--c-color-green)";
        predictTxt.style.textShadow = "0 0 6px hsla(157, 80%, 43%, 0.75), 0 0 14px hsla(157, 80%, 43%, 0.55), 0 0 26px hsla(157, 80%, 43%, 0.35)";
        accent.style.borderLeft = "24px solid var(--c-color-green)";
        let scaledProb = (probability - 0.5) * 2; 
        hue = 20 + (scaledProb * 100); 
    } else {
        predictTxt.innerHTML = '<img src="assets/triangle-down.svg" style="height: 64px; transform: scaleX(0.8)scaleY(1.5);" alt="Down Arrow">DOWN';
        predictTxt.style.color = "var(--c-color-red)";
        predictTxt.style.textShadow = "0 0 6px hsla(0, 81%, 57%, 0.57), 0 0 14px hsla(0, 81%, 57%, 0.3), 0 0 26px hsla(0, 81%, 57%, 0.35)";
        accent.style.borderLeft = "24px solid var(--c-color-red)";
        let scaledProb = (0.5 - probability) * 2; 
        hue = 50 - (scaledProb * 50); 
    }

    meterfill.style.backgroundColor = `hsl(${hue}, 60%, 64%)`;
    meterfill.style.boxShadow = `0 0 10px hsl(${hue}, 80%, 55%)`;
    meterfill.style.height = `${(probability * 100)}%`;
    confidenceTxt.textContent = `Confidence: ${(probability * 100).toFixed(1)}%`;
    confidenceTxt.style.color = `hsl(${hue}, 80%, 55%)`;
    confidenceTxt.style.textShadow = `0 0 6px hsl(${hue}, 80%, 55%, 0.75), 0 0 14px hsl(${hue}, 80%, 55%, 0.55), 0 0 26px hsl(${hue}, 80%, 55%, 0.35)`;
}

function topTokens(data, onCardClick) {
    if (!data || !Array.isArray(data)) return; 

    const leaderImg = document.querySelector("img.leader");
    const leaderName = document.querySelector("span.leader");
    const gainerImg = document.querySelector("img.gainer");
    const gainerName = document.querySelector("span.gainer");
    const volumeImg = document.querySelector("img.volumeLeader");
    const volumeName = document.querySelector("span.volumeLeader");
    const undervaluedImg = document.querySelector("img.underValued");
    const undervaluedName = document.querySelector("span.underValued");
    const details = document.querySelectorAll(".details_top p");
    const cards = document.querySelectorAll(".topTokens .cards");

    const marketLeader = data.find(token => token.market_cap_rank === 1);
    if (marketLeader) {
        leaderImg.src = marketLeader.image;
        leaderName.textContent = marketLeader.name;
        details[0].textContent = `Price: $${Number(marketLeader.current_price || 0).toLocaleString("en-US", { maximumFractionDigits: 4 })}`;
        cards[0].style.cursor = "pointer";
        cards[0].onclick = () => onCardClick(marketLeader.id);
    }

    let gainer = data[0];
    for (let i = 1; i < data.length; i++) {
        if (data[i].price_change_percentage_24h > gainer.price_change_percentage_24h) gainer = data[i];
    }
    
    if (gainer) {
        gainerImg.src = gainer.image;
        gainerName.textContent = gainer.name;
        details[1].textContent = `24h Change: ${Number(gainer.price_change_percentage_24h || 0).toLocaleString("en-US", { maximumFractionDigits: 4 })}%`;
        cards[1].style.cursor = "pointer";
        cards[1].onclick = () => onCardClick(gainer.id);
    }

    let volumeLeader = data[0];
    for (let i = 1; i < data.length; i++) {
        if (data[i].total_volume > volumeLeader.total_volume) volumeLeader = data[i];
    }
    
    if (volumeLeader) {
        volumeImg.src = volumeLeader.image;
        volumeName.textContent = volumeLeader.name;
        details[2].textContent = `Volume: $${formatCash(Number(volumeLeader.total_volume || 0))}`;
        cards[2].style.cursor = "pointer";
        cards[2].onclick = () => onCardClick(volumeLeader.id);
    }

    let underValued = data[0];
    for (let i = 1; i < data.length; i++) {
        if (data[i].price_change_percentage_24h < underValued.price_change_percentage_24h) underValued = data[i];
    }

    if (underValued) {
        undervaluedImg.src = underValued.image;
        undervaluedName.textContent = underValued.name;
        details[3].textContent = `24h Drop: ${Number(underValued.price_change_percentage_24h || 0).toFixed(2)}%`;
        cards[3].style.cursor = "pointer";
        cards[3].onclick = () => onCardClick(underValued.id);
    }
}

function setupSearch(tokensArray, onSelect) {
    const input = document.querySelector("form input");
    const results = document.querySelector(".searchResults");
    const form = document.querySelector("form");

    const handlePick = (token) => {
        input.value = token;
        results.style.display = "none";
        results.innerHTML = "";
        onSelect(token);
    };

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        const query = input.value.toLowerCase().trim();
        const match = tokensArray.find(t => t.toLowerCase() === query);
        if (match) handlePick(match);
        else {
            const first = results.querySelector("p:not([style*='pointer-events'])");
            if (first) handlePick(first.textContent);
        }
    });

    input.addEventListener("input", () => {
        const query = input.value.toLowerCase().trim();
        results.innerHTML = "";
        if (!query) return results.style.display = "none";
        const filtered = tokensArray.filter(t => t.toLowerCase().includes(query));
        results.style.display = "block";
        if (filtered.length > 0) {
            filtered.forEach(token => {
                const p = document.createElement("p");
                p.textContent = token;
                p.style.cursor = "pointer";
                results.appendChild(p);
            });
        } else {
            results.innerHTML = `<p style="padding:8px 24px; pointer-events:none;">Token not found.</p>`;
        }
    });

    results.addEventListener("mousedown", (e) => {
        if (e.target.tagName === "P" && e.target.style.pointerEvents !== "none") handlePick(e.target.textContent);
    });
}

// Chart fetches its data entirely on its own, immune to ML crashes
async function getOhlcForChart(tokenId) {
    const cache = JSON.parse(localStorage.getItem('ohlcCache')) || [];
    const cachedEntry = cache.find((item) => item.token === tokenId);
    
    if (cachedEntry && cachedEntry.ohlc && cachedEntry.ohlc.length > 0) {
        return cachedEntry.ohlc.map(c => ({ time: c.time, close: c.close }));
    }

    try {
        const symbol = symbolMap[tokenId.toLowerCase()] || "BTC";
        const response = await fetch(`https://min-api.cryptocompare.com/data/v2/histoday?fsym=${symbol}&tsym=USD&limit=30`);
        const json = await response.json();
        return json.Data.Data.map(candle => ({
            time: candle.time * 1000,
            close: candle.close
        }));
    } catch (error) {
        console.error("Chart fetch failed:", error);
        return [];
    }
}

async function main() {
    const searchToggle = document.getElementById("searchToggle");
    const form = document.querySelector("form");
    const searchInput = form.querySelector("input");
    const header = document.querySelector("header");
    const canvas = document.getElementById('priceChart');
    let searchFlag = false;

    searchToggleMob(searchFlag, searchToggle, header, searchInput);
    
    const searchResults = form.querySelector(".searchResults");
    searchInput.addEventListener("focus", () => searchResults.style.display = "block");
    searchInput.addEventListener("blur", () => {
        setTimeout(() => {
            if (!form.contains(document.activeElement)) searchResults.style.display = "none";
        }, 120);
    });

    async function triggerPrediction(coinId) {
        const liveProb = await predict(coinId);
        confidenceUpdater(liveProb, coinId);
        const selectedOhlc = await getOhlcForChart(coinId);
        createChart(canvas, liveProb, selectedOhlc);
        scrollTo({ top: document.querySelector(".chartSection").offsetTop - 100, behavior: "smooth" });
    }

    marketForecastData();
    const data = await getTokenData();

    await triggerPrediction("bitcoin");

    if (data) topTokens(data, triggerPrediction);
    setupSearch(TOKENS, triggerPrediction);
}

main();