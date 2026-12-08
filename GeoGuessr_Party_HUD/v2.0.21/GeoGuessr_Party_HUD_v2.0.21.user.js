// ==UserScript==
// @name         GeoGuessr Party HUD (Map Info + Game URL Copier)
// @namespace    https://www.geoguessr.com/
// @version      2.0.21
// @description  Party Lobby/Broadcast HUD: map/settings, Auto/Manual victories, game URL copy, resize/hide, five-minute game URL cache.
// @match        https://www.geoguessr.com/*
// @match        https://www.geoguessr.com/party/broadcast/*
// @run-at       document-idle
// @grant        GM_setClipboard
// ==/UserScript==

(() => {
    'use strict';

    const initialUrl = location.href;
    const isLobby = () => /^\/(?:[a-z]{2}\/)?party\/lobby(?:\/|$)/.test(location.pathname);
    const getBroadcastPartyId = (pathname = location.pathname) => {
        const match = pathname.match(/^\/(?:[a-z]{2}\/)?party\/broadcast\/([^/?#]+)\/?$/);
        if (!match) return null;
        try { return decodeURIComponent(match[1]); } catch { return null; }
    };
    const isBroadcast = () => Boolean(getBroadcastPartyId());
    const isHudPage = () => isLobby() || isBroadcast();
    const isBareLobby = () => /^\/(?:[a-z]{2}\/)?party\/lobby\/?$/.test(location.pathname);

    // /party/lobby の場合、head内のcanonicalからロビーID付きURLを探す。
    // 別ドメインやロビー以外のURLは受け付けない。ページ移動はしない。
    function getCanonicalLobbyUrl() {
        if (!isBareLobby()) return null;
        const href = document.querySelector('link[rel="canonical"][href]')?.getAttribute('href');
        if (!href) return null;
        try {
            const url = new URL(href, location.href);
            if (url.origin !== location.origin) return null;
            if (!/^\/(?:[a-z]{2}\/)?party\/lobby\/[^/]+\/?$/.test(url.pathname)) return null;
            return url.href; // ?j=1 などもそのまま保持する
        } catch {
            return null;
        }
    }

    function getLobbySourceUrl() {
        return getCanonicalLobbyUrl() || location.href;
    }

    // SPAで /party/lobby のURLが変わらずcanonicalだけ変わるケースも監視。
    function getPageStateKey() {
        return `${location.href}|${getCanonicalLobbyUrl() || ''}`;
    }

    function partyMatchesLobbyUrl(party, url) {
        if (!party) return false;
        const pathname = new URL(url, location.href).pathname;
        const broadcastId = getBroadcastPartyId(pathname);
        if (broadcastId) return party.partyId === broadcastId;
        const match = pathname.match(/\/party\/lobby\/([^/]+)/);
        const expectedCode = match ? decodeURIComponent(match[1]) : '';
        const actualCode = party?.joinCode?.code;
        return !expectedCode || !actualCode || expectedCode === actualCode;
    }
    let lastUrl = '';
    let requestVersion = 0;
    let hudStyles;
    let mapPanel;
    let infoPanel;
    let mapLink;
    let details;
    let bluePanel;
    let redPanel;
    let blueValue;
    let redValue;
    let blueControl;
    let redControl;
    let winResetButton;
    let winModeToggleButton;
    let winActionsGroup;
    // 通常はGeoguessrのvictoriesを自動反映。必要なときだけ手動に切替。
    // AutoからManualへ切り替えた瞬間だけ、自動勝ち数を手動値に取り込む。
    // ManualからAutoに戻る際は手動値を自動へ反映しない。
    let winDisplayMode = 'auto';
    let latestAutomaticWins = { blue: null, red: null };
    let countersSwapped = false;
    let lastRolePollAt = 0;
    let rolePollPending = false;
    let copyButton;
    let copyMessage;
    let copyMessageTimeout;
    let copyReminder;
    // 結果画面でlobbyIdが消えても直前のゲームURLを5分保持する。
    // 結果表示直後は10秒光り、失効直前の10秒はCopyボタン内でカウントする。
    const COPY_GRACE_MS = 5 * 60 * 1000;
    const COPY_INITIAL_REMINDER_MS = 10 * 1000;
    const COPY_EXPIRY_WARNING_MS = 10 * 1000;
    const COPY_ACTIVE_POLL_MS = 1800;
    const COPY_IDLE_POLL_MS = 5000;
    let lastGameForCopy = null;
    let gameIdMissingSince = 0;
    let reminderUntil = 0;
    let reminderPhase = null; // 'result' / 'expiry' / null
    let expiryReminderDismissed = false;
    let remindedGameId = null;
    let copiedReminderGameId = null;
    let previousGameState = null;
    let lastCopyObservationAt = -1;
    let activeCounterKey = '';
    // 同じパーティーのLobby / Broadcast間で手動勝ち数を共有するための参加コード。
    // Broadcastから取得できなければpartyIdを別キーとして使用する。
    let broadcastJoinCode = '';
    const wins = { blue: 0, red: 0 };

    // Lobby / Broadcast情報の定期取得を、カウンター／CopyだけでなくMap・Mode・Time・HPにも適用。
    // mapSlugが変わったときは即再取得。マップ名は通常60秒ごとに再確認する。
    const MAP_NAME_REFRESH_MS = 60 * 1000;
    const MAP_NAME_RETRY_MS = 15 * 1000;
    const mapNameCache = new Map();
    const mapNameRequests = new Map();
    let displayedMapId = null;
    let presentedSettingsSignature = null;
    let lastSettingsObservationAt = -1;

    // 全HUD共通の表示倍率。ロビーが変わっても保持する（勝ち数とは別保存）。
    const HUD_SCALE_KEY = 'gg-party-map-info:scale';
    const HUD_SCALE_MIN = 0.7;
    const HUD_SCALE_MAX = 1.6;
    const HUD_SCALE_STEP = 0.1;
    let hudScale = 1.0;
    let shrinkButton;
    let enlargeButton;
    // HUD全体の一時的な非表示（再読み込みで元に戻る）。
    // 画面右端に小さな再表示ボタンだけを残す。
    let hudHidden = false;
    let visibilityToggleButton;

    function readHudScale() {
        try {
            const saved = Number(localStorage.getItem(HUD_SCALE_KEY));
            if (Number.isFinite(saved) && saved >= HUD_SCALE_MIN && saved <= HUD_SCALE_MAX) {
                return Math.round(saved * 10) / 10;
            }
        } catch (error) {
            console.warn('[GeoGuessr Map Info] Cannot read HUD scale', error);
        }
        return 1.0;
    }

    function updateScaleControls() {
        if (shrinkButton) {
            shrinkButton.disabled = hudScale <= HUD_SCALE_MIN;
            shrinkButton.title = `全体を縮小（現在 ${Math.round(hudScale * 100)}%）`;
        }
        if (enlargeButton) {
            enlargeButton.disabled = hudScale >= HUD_SCALE_MAX;
            enlargeButton.title = `全体を拡大（現在 ${Math.round(hudScale * 100)}%）`;
        }
    }

    function applyHudScale() {
        document.documentElement.style.setProperty('--gg-party-hud-scale', String(hudScale));
        updateScaleControls();
        centerHudGap();  // コピー用ボタンも連動して位置と高さを更新
    }

    function changeHudScale(direction) {
        const newScale = Math.max(HUD_SCALE_MIN, Math.min(HUD_SCALE_MAX,
            Math.round((hudScale + direction * HUD_SCALE_STEP) * 10) / 10));
        if (newScale === hudScale) return;
        hudScale = newScale;
        try {
            localStorage.setItem(HUD_SCALE_KEY, String(hudScale));
        } catch (error) {
            console.warn('[GeoGuessr Map Info] Cannot save HUD scale', error);
        }
        applyHudScale();
    }

    function makeScaleButton(side) {
        const shrink = side === 'blue';
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `gg-party-scale-button gg-party-scale-${side}`;
        button.textContent = '■';
        button.setAttribute('aria-label', shrink ? 'HUDを10%縮小' : 'HUDを10%拡大');
        button.title = shrink ? '全体を縮小' : '全体を拡大';
        button.addEventListener('click', () => changeHudScale(shrink ? -1 : 1));
        if (shrink) shrinkButton = button;
        else enlargeButton = button;
        return button;
    }

    function findNameDeep(value, depth = 0) {
        if (!value || typeof value !== 'object' || depth > 8) return null;

        if (Array.isArray(value)) {
            for (const item of value) {
                const name = findNameDeep(item, depth + 1);
                if (name) return name;
            }
            return null;
        }

        for (const key of ['name', 'mapName']) {
            if (typeof value[key] === 'string' && value[key].trim()) {
                return value[key].trim();
            }
        }

        for (const [key, child] of Object.entries(value)) {
            if (['user', 'author', 'creator', 'owner'].includes(key)) continue;
            const name = findNameDeep(child, depth + 1);
            if (name) return name;
        }
        return null;
    }

    async function fetchMapName(mapId) {
        const id = encodeURIComponent(mapId);
        const urls = [
            `/api/maps/${id}`,
            `/api/v3/search/map/${id}`,
        ];

        for (const url of urls) {
            try {
                const response = await fetch(url, {
                    credentials: 'include',
                    headers: { Accept: 'application/json' },
                });
                console.debug(`[GeoGuessr Map Info] ${url} -> ${response.status}`);
                if (!response.ok) continue;

                const data = await response.json();
                const name = findNameDeep(data);
                if (name) return name;
            } catch (error) {
                console.warn(`[GeoGuessr Map Info] Failed: ${url}`, error);
            }
        }
        return 'Unknown';
    }

    // GeoGuessrの新HTML（TanStack Router）では __NEXT_DATA__ がなく、
    // <script data-tsr-stream-part> の中に initialParty:$R[63]={...} のような
    // JavaScriptのシリアライズ形式で設定が含まれる。実行・evalせずに必要な値だけ読む。
    function extractSsrObject(source, key) {
        if (typeof source !== 'string' || !source) return null;
        const pattern = new RegExp(String.raw`(?:^|[,{])\s*${key}\s*:\s*(?:\$R\[\d+\]\s*=\s*)?\{`, 'g');
        const match = pattern.exec(source);
        if (!match) return null;
        const start = match.index + match[0].lastIndexOf('{');
        let depth = 0;
        let quote = null;
        let escaped = false;
        for (let i = start; i < source.length; i++) {
            const ch = source[i];
            if (quote) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'" || ch === '`') {
                quote = ch;
            } else if (ch === '{') {
                depth++;
            } else if (ch === '}') {
                depth--;
                if (depth === 0) return source.slice(start, i + 1);
            }
        }
        return null;
    }

    function readSsrValue(source, key) {
        if (!source) return undefined;
        const pattern = new RegExp(String.raw`(?:^|[,{])\s*${key}\s*:\s*(?:"((?:\\.|[^"\\])*)"|(-?\d+(?:\.\d+)?)|(![01]|true|false|null))`);
        const match = pattern.exec(source);
        if (!match) return undefined;
        if (match[1] !== undefined) {
            try { return JSON.parse(`"${match[1]}"`); }
            catch { return match[1]; }
        }
        if (match[2] !== undefined) return Number(match[2]);
        switch (match[3]) {
            case '!0': case 'true': return true;
            case '!1': case 'false': return false;
            case 'null': return null;
            default: return undefined;
        }
    }

    // TanStack SSR: initialMemberInfo.members からユーザーごとのteamと参加状態を読む。
    // 値は JavaScript リテラルだが eval はしない（元のSSR解析と同じ）。
    function sliceBalancedSsr(source, start, opening, closing) {
        if (!source || source[start] !== opening) return null;
        let depth = 0;
        let quote = null;
        let escaped = false;
        for (let i = start; i < source.length; i++) {
            const ch = source[i];
            if (quote) {
                if (escaped) escaped = false;
                else if (ch === '\\') escaped = true;
                else if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'" || ch === '`') {
                quote = ch;
            } else if (ch === opening) {
                depth++;
            } else if (ch === closing) {
                depth--;
                if (depth === 0) return source.slice(start, i + 1);
            }
        }
        return null;
    }

    function extractSsrArray(source, key) {
        if (!source) return null;
        const pattern = new RegExp(String.raw`(?:^|[,{])\s*${key}\s*:\s*(?:\$R\[\d+\]\s*=\s*)?\[`);
        const match = pattern.exec(source);
        if (!match) return null;
        const start = match.index + match[0].lastIndexOf('[');
        return sliceBalancedSsr(source, start, '[', ']');
    }

    function parseSsrMembers(source) {
        const memberInfo = extractSsrObject(source, 'initialMemberInfo');
        const array = extractSsrArray(memberInfo, 'members');
        if (!array) return [];
        const members = [];
        // 配列のトップレベル要素だけを列挙。member.clubの入れ子は飛ばす。
        let i = 1;
        while (i < array.length - 1) {
            while (i < array.length - 1 && /[\s,]/.test(array[i])) i++;
            const ref = /^\$R\[\d+\]\s*=\s*/.exec(array.slice(i));
            if (ref) i += ref[0].length;
            if (array[i] !== '{') {
                // 想定外の要素は安全側に倒し、手動表示へ戻す。
                break;
            }
            const objectSource = sliceBalancedSsr(array, i, '{', '}');
            if (!objectSource) break;
            members.push({
                userId: readSsrValue(objectSource, 'userId'),
                team: readSsrValue(objectSource, 'team'),
                isPlaying: readSsrValue(objectSource, 'isPlaying'),
                isInCurrentGame: readSsrValue(objectSource, 'isInCurrentGame'),
                isBenched: readSsrValue(objectSource, 'isBenched'),
                clientType: readSsrValue(objectSource, 'clientType'),
                victories: readSsrValue(objectSource, 'victories'),
            });
            i += objectSource.length;
        }
        return members;
    }

    function readSsrViewerId(source) {
        // initialParty.ownerはホストであって閲覧者とは限らないので使わない。
        const accountOuter = extractSsrObject(source, 'account');
        const accountInner = extractSsrObject(accountOuter, 'account') || accountOuter;
        const userObject = extractSsrObject(accountInner, 'user');
        return readSsrValue(userObject, 'userId') ?? null;
    }

    function attachViewerRole(party, viewerId, members) {
        if (!party) return party;
        party.hudViewerId = viewerId || null;
        party.hudMembers = Array.isArray(members) ? members : [];
        party.hudCurrentMember = viewerId
            ? (members || []).find(member => member?.userId === viewerId) || null
            : null;
        return party;
    }

    function parseTanStackParty(documentNode) {
        const scripts = documentNode.querySelectorAll('script[data-tsr-stream-part], script:not([src])');
        for (const script of scripts) {
            const source = script.textContent || '';
            if (!source.includes('initialParty:')) continue;
            const partyObject = extractSsrObject(source, 'initialParty');
            if (!partyObject) continue;
            const settingsObject = extractSsrObject(partyObject, 'gameSettings');
            const joinCodeObject = extractSsrObject(partyObject, 'joinCode');
            const gameSettings = settingsObject ? {} : null;
            if (gameSettings) {
                for (const key of [
                    'mapSlug', 'forbidMoving', 'forbidZooming', 'forbidRotating',
                    'roundTime', 'maxRoundTime', 'initialHealth',
                ]) {
                    const value = readSsrValue(settingsObject, key);
                    if (value !== undefined) gameSettings[key] = value;
                }
            }
            const party = {
                partyId: readSsrValue(partyObject, 'partyId') ?? null,
                lobbyId: readSsrValue(partyObject, 'lobbyId') ?? null,
                gameType: readSsrValue(partyObject, 'gameType') ?? null,
                gameState: readSsrValue(partyObject, 'gameState') ?? null,
                gameSettings,
                joinCode: joinCodeObject ? {code: readSsrValue(joinCodeObject, 'code') ?? null} : null,
            };
            if (party.partyId || party.lobbyId || party.gameSettings?.mapSlug) {
                return attachViewerRole(party, readSsrViewerId(source), parseSsrMembers(source));
            }
        }
        return null;
    }

    function parseParty(documentNode) {
        // 旧Next.js方式にも引き続き対応。
        const node = documentNode.getElementById('__NEXT_DATA__');
        if (node) {
            try {
                const data = JSON.parse(node.textContent);
                const props = data?.props?.pageProps;
                const party = props?.initialParty;
                if (party) {
                    const userId = props?.account?.user?.userId
                        || props?.user?.userId || null;
                    return attachViewerRole(party, userId, props?.initialMemberInfo?.members);
                }
            } catch (error) {
                console.debug('[GeoGuessr Party HUD] Old Next.js data parse failed', error);
            }
        }
        return parseTanStackParty(documentNode);
    }

    // Broadcastの初期HTMLはpartyIdとneedsAccountだけで、ロビー設定は含まれない。
    // 公式のBroadcastが利用している、読み取り専用のParty APIで取得する。
    // HTMLを取得するLobbyとは入口を分け、以後は同じHUD更新処理を使用する。
    const BROADCAST_MEMBERS_REFRESH_MS = 12000;
    const broadcastMemberCache = new Map();

    function readPartyMemberList(obj) {
        const candidates = [
            obj?.hudMembers, obj?.members, obj?.initialMemberInfo?.members,
            obj?.memberInfo?.members, obj?.partyMembers,
        ];
        return candidates.find(list => Array.isArray(list) && list.length > 0) || [];
    }

    async function fetchBroadcastMembers(party, partyId) {
        // API返答に参加者のvictoriesがあればそれを利用する。
        // 別APIの /members は「閲覧者が参加しているパーティー」を指し得るため
        // Broadcast中のpartyIdと一致する保証がなく、使用しない。
        const direct = readPartyMemberList(party);
        // メンバー配列はあってもvictoriesが省略される応答では、
        // ロビーHTMLからより完全な情報を取得できるか試す。
        const completeVictories = direct.length > 0 && direct.every(member => {
            const team = String(member?.team || '').toLowerCase();
            return (team !== 'blue' && team !== 'red') ||
                (Number.isSafeInteger(member?.victories) && member.victories >= 0);
        });
        if (completeVictories) return direct;
        const joinCode = party?.joinCode?.code;
        if (typeof joinCode !== 'string' || !/^[a-z0-9_-]{3,32}$/i.test(joinCode)) return direct;
        if (party?.partySettings?.hideJoinInfo === true) return direct;
        const cached = broadcastMemberCache.get(partyId);
        if (cached && cached.joinCode === joinCode && Date.now() - cached.checkedAt < BROADCAST_MEMBERS_REFRESH_MS) {
            return cached.members.length ? cached.members : direct;
        }
        let members = [];
        try {
            // HTMLを文字列として読むだけ。ロビーに参加する操作は一切しない。
            const url = `/party/lobby/${encodeURIComponent(joinCode)}?j=1`;
            const response = await fetch(url, {
                credentials: 'include', cache: 'no-store', headers: { Accept: 'text/html' },
            });
            if (response.ok) {
                const doc = new DOMParser().parseFromString(await response.text(), 'text/html');
                const lobbyParty = parseParty(doc);
                if (lobbyParty?.partyId === partyId) members = lobbyParty.hudMembers || [];
            }
        } catch (error) {
            console.debug('[GeoGuessr Party HUD] Broadcast members unavailable', error);
        }
        broadcastMemberCache.set(partyId, {joinCode, members, checkedAt: Date.now()});
        return members.length ? members : direct;
    }

    async function fetchBroadcastParty(url) {
        const partyId = getBroadcastPartyId(new URL(url, location.href).pathname);
        if (!partyId) return null;
        const response = await fetch(`/api/v4/parties/v2/${encodeURIComponent(partyId)}`, {
            credentials: 'include', cache: 'no-store', headers: { Accept: 'application/json' },
        });
        if (!response.ok) throw new Error(`Broadcast Party API: HTTP ${response.status}`);
        const raw = await response.json();
        // GeoGuessrのHTTPクライアントによるpayload包装と、素のJSONの両方に対応。
        const party = [raw?.payload, raw?.data?.party, raw?.data, raw?.party, raw]
            .find(value => value && typeof value === 'object' &&
                (value.gameSettings || value.gameType || value.partyId));
        if (!party) throw new Error('Broadcast Party API: party data is missing');
        if (party.partyId && party.partyId !== partyId) {
            throw new Error('Broadcast Party API: partyId mismatch');
        }
        const members = await fetchBroadcastMembers(party, partyId);
        return attachViewerRole({ ...party, partyId }, null, members);
    }

    async function fetchLatestParty(url = getLobbySourceUrl()) {
        if (getBroadcastPartyId(new URL(url, location.href).pathname)) {
            return fetchBroadcastParty(url);
        }
        const response = await fetch(url, {
            credentials: 'include',
            headers: { Accept: 'text/html' },
            cache: 'no-store',
        });
        if (!response.ok) throw new Error(`Lobby HTML: HTTP ${response.status}`);
        const html = await response.text();
        const doc = new DOMParser().parseFromString(html, 'text/html');
        return parseParty(doc);
    }

    function getMode(settings) {
        if (settings.forbidMoving === false) return 'Move';
        if (settings.forbidMoving === true && settings.forbidZooming === true && settings.forbidRotating === true) return 'NMPZ';
        if (settings.forbidMoving === true && settings.forbidZooming === false && settings.forbidRotating === false) return 'NM';
        return 'Custom';
    }

    // 勝ち数はロビーごとに保存。設定のRefreshとは独立している。
    function getCounterKey() {
        // ロビーでは参加コード、BroadcastではAPIから判明した参加コードを優先。
        // 共有できない場合はBroadcastのpartyIdを使い、別パーティーと混ぜない。
        const pathname = new URL(getLobbySourceUrl(), location.href).pathname;
        const match = pathname.match(/\/party\/lobby\/([^/?#]+)/);
        const keyId = match ? decodeURIComponent(match[1])
            : (isBroadcast() ? (broadcastJoinCode || getBroadcastPartyId()) : 'unknown');
        return `gg-party-duels-wins:${keyId}`;
    }

    function loadWins() {
        const key = getCounterKey();
        if (activeCounterKey === key) return;
        activeCounterKey = key;
        try {
            const data = JSON.parse(localStorage.getItem(key) || '{}');
            wins.blue = Number.isSafeInteger(data.blue) && data.blue >= 0 ? data.blue : 0;
            wins.red = Number.isSafeInteger(data.red) && data.red >= 0 ? data.red : 0;
        } catch {
            wins.blue = 0;
            wins.red = 0;
        }
        renderWins();
    }

    function saveWins() {
        if (activeCounterKey) {
            try {
                localStorage.setItem(activeCounterKey, JSON.stringify(wins));
            } catch (error) {
                console.warn('[GeoGuessr Map Info] Could not save win counts', error);
            }
        }
    }

    // victoriesはチーム合計ではなくメンバーごとの記録。
    // Duelsはチームに1人だが、TeamDuelsでは同じ勝利が複数人に付くことがあるため
    // 二重計上を避け、各色の参加者のvictories最大値を表示する。
    // 取得できない色は0と誤表示せず「–」で区別する。
    function readAutomaticWins(party) {
        const result = { blue: null, red: null };
        for (const member of party?.hudMembers || []) {
            const side = typeof member?.team === 'string' ? member.team.toLowerCase() : '';
            if (side !== 'blue' && side !== 'red') continue;
            const victories = member?.victories;
            if (!Number.isSafeInteger(victories) || victories < 0) continue;
            result[side] = result[side] === null ? victories : Math.max(result[side], victories);
        }
        return result;
    }

    function renderWins() {
        for (const [side, valueElement] of [['blue', blueValue], ['red', redValue]]) {
            if (!valueElement) continue;
            const value = winDisplayMode === 'manual' ? wins[side] : latestAutomaticWins[side];
            valueElement.textContent = value === null ? '–' : String(value);
            valueElement.classList.toggle('gg-win-long-value', String(value ?? '').length >= 4);
            valueElement.title = winDisplayMode === 'manual'
                ? `${side === 'blue' ? '青' : '赤'}：手動の勝ち数`
                : `${side === 'blue' ? '青' : '赤'}：参加者のvictories（自動取得、未取得は–）`;
        }
        centerHudGap(); // 桁数が変化したときも中央の余白を揃える
    }

    function updateWinModeUi() {
        const auto = winDisplayMode === 'auto';
        bluePanel?.classList.toggle('gg-party-auto-wins', auto);
        redPanel?.classList.toggle('gg-party-auto-wins', auto);
        if (winModeToggleButton) {
            // テキストボタンではなく固定サイズのアイコン。常にMode側に置く。
            // 鉛筆=手動へ、循環矢印=自動へ（アイコンは切替先を示す）。
            winModeToggleButton.classList.toggle('gg-win-manual-active', !auto);
            winModeToggleButton.title = auto
                ? '手動モードに切り替え（現在のvictoriesを引き継ぐ）'
                : '自動モードに戻す（手動値は自動へ反映しない）';
            winModeToggleButton.setAttribute('aria-label', winModeToggleButton.title);
            winModeToggleButton.setAttribute('aria-pressed', String(!auto));
        }
        renderWins();
    }

    function toggleWinDisplayMode() {
        if (winDisplayMode === 'auto') {
            // Auto → Manual の一方向のみ、現在の自動値を手動値へコピーする。
            // 未取得（null）の色は既存の手動値を保持する。
            loadWins();
            for (const side of ['blue', 'red']) {
                const value = latestAutomaticWins[side];
                if (Number.isSafeInteger(value) && value >= 0) wins[side] = value;
            }
            saveWins();
            winDisplayMode = 'manual';
        } else {
            // Manual → Auto は値をコピーしない（手動値は保存したまま）。
            winDisplayMode = 'auto';
        }
        updateWinModeUi();
    }

    function observeAutomaticWins(party) {
        if (!isDuelsParty(party)) return;
        latestAutomaticWins = readAutomaticWins(party);
        if (winDisplayMode === 'auto') renderWins();
    }

    function changeWins(side, delta) {
        loadWins();
        wins[side] = Math.max(0, wins[side] + delta);
        renderWins();
        saveWins();
    }

    function resetWins() {
        loadWins();
        wins.blue = 0;
        wins.red = 0;
        renderWins();
        saveWins();
    }

    // Partyのゲーム種別のみを調べる。Move/NM/NMPZの設定とは区別する。
    function isDuelsParty(party) {
        const candidates = [
            party?.gameType,
            party?.gameMode,
            party?.type,
            party?.gameSettings?.gameType,
            party?.gameSettings?.gameMode,
            party?.gameSettings?.type,
        ];
        return candidates.some(value =>
            typeof value === 'string' &&
            /^(?:team[\s_-]*duels?|duels?)$/i.test(value.trim())
        );
    }

    // 対戦中の本人が赤チームである場合だけ、左右のHPバーに合わせて入れ替える。
    // Presenter / Spectating / ロビー待機では isPlaying と isInCurrentGame が
    // ともに true にならない限り反転させない（不明時は通常表示）。
    function shouldSwapForParty(party) {
        // Broadcastは観戦ビュー。視聴者が参加者でも左右は通常配置にする。
        if (isBroadcast()) return false;
        const member = party?.hudCurrentMember;
        return isDuelsParty(party)
            && member?.team?.toLowerCase?.() === 'red'
            && member.isPlaying === true
            && member.isInCurrentGame === true
            && member.isBenched !== true
            && !/presenter|spectat/i.test(String(member.clientType || ''));
    }

    function placeCounterControl(control, side) {
        if (!control) return;
        const buttons = control.querySelector('.gg-win-buttons');
        const number = control.querySelector('.gg-win-number');
        const scaleButton = control.querySelector('.gg-party-scale-button');
        if (!buttons || !number || !scaleButton) return;
        // +-は外側、サイズ変更■は常に内側（画面中央側）。
        if (side === 'left') control.replaceChildren(buttons, number, scaleButton);
        else control.replaceChildren(scaleButton, number, buttons);
    }

    function setCounterSwapped(swapped) {
        if (!bluePanel || !redPanel || !blueControl || !redControl) return;
        const next = Boolean(swapped);
        if (countersSwapped === next) return;
        countersSwapped = next;
        const left = next ? redControl : blueControl;
        const right = next ? blueControl : redControl;
        placeCounterControl(left, 'left');
        placeCounterControl(right, 'right');
        bluePanel.replaceChildren(left);
        // ResetとAuto/Manual切替は同一の操作枠内にまとめ、左右反転でもMode側へ固定。
        redPanel.replaceChildren(right, winActionsGroup);
        bluePanel.classList.toggle('gg-party-hud-swapped', next);
        redPanel.classList.toggle('gg-party-hud-swapped', next);
        centerHudGap();
    }

    function applyCounterRole(party) {
        setCounterSwapped(shouldSwapForParty(party));
    }

    // ロビー中はゲームID・チーム状態・マップ設定をまとめて監視する。
    // 試合中は約1.8秒ごと、待機中は約5秒ごと。追加のロビー通信は発生させない。
    async function pollPartyState() {
        if (rolePollPending || !isHudPage()) return;
        const interval = lastGameForCopy || gameIdMissingSince ? COPY_ACTIVE_POLL_MS : COPY_IDLE_POLL_MS;
        if (Date.now() - lastRolePollAt < interval) return;
        lastRolePollAt = Date.now();
        rolePollPending = true;
        const pageKey = getPageStateKey();
        const requestStartedAt = Date.now();
        try {
            const party = await fetchLatestParty(getLobbySourceUrl());
            if (isHudPage() && getPageStateKey() === pageKey) {
                observeCopyGame(party, requestStartedAt);
                syncPartySettings(party, requestStartedAt);
            }
        } catch (error) {
            console.debug('[GeoGuessr Party HUD] Lobby-state refresh unavailable', error);
            // 通信が失敗した場合はゲーム状態を消さず、次回の取得を待つ。
        } finally {
            rolePollPending = false;
        }
    }

    function showWinsForParty(party) {
        const duels = isDuelsParty(party);
        // Live Challenge / BullseyeなどDuels以外のモードでも、
        // 勝ち数の代わりに倍率変更の小さい■を左右に表示する。
        const scaleOnly = Boolean(party?.gameSettings) && !duels;
        const showPanels = duels || scaleOnly;
        if (bluePanel) {
            bluePanel.hidden = !showPanels;
            bluePanel.classList.toggle('gg-party-scale-only', scaleOnly);
            // Live Challenge → Duels の切替時に stale なクラスが残るのを防ぐ。
            // Duels のときは現在の Auto/Manual 状態を必ず再適用し、
            // それ以外では勝ち数表示専用レイアウトを明示的に外す。
            bluePanel.classList.toggle('gg-party-auto-wins', duels && winDisplayMode === 'auto');
        }
        if (redPanel) {
            redPanel.hidden = !showPanels;
            redPanel.classList.toggle('gg-party-scale-only', scaleOnly);
            redPanel.classList.toggle('gg-party-auto-wins', duels && winDisplayMode === 'auto');
        }
        applyCounterRole(duels ? party : null);
        if (duels) {
            updateWinModeUi();
            observeAutomaticWins(party);
        }
        centerHudGap();
    }

    // Duels/TeamDuelsの左右カウンター間隔はv2.0.7の広さを維持する。
    // Live Challenge/Bullseyeなど全モードで同じ隙間を確保する。
    // 倍率ボタンだけのモードでは、
    // 一時的にカウンター全体の寸法を測ってDuelsと同じ目標隙間を計算する。
    // 左右の隙間は画面中央に対称に配置する。
    function centerHudGap() {
        const root = document.documentElement;
        root.style.setProperty('--gg-party-hud-left-shift', '0px');
        root.style.setProperty('--gg-party-hud-right-shift', '0px');
        if (hudHidden) {
            positionHudVisibilityToggle();
            return;
        }
        if (!mapPanel || !infoPanel || !isHudPage()) {
            positionCopyButton();
            return;
        }
        const hasSidePanels = bluePanel && redPanel && !bluePanel.hidden && !redPanel.hidden;
        const scaleOnly = hasSidePanels && bluePanel.classList.contains('gg-party-scale-only');
        const autoWins = hasSidePanels && !scaleOnly && bluePanel.classList.contains('gg-party-auto-wins');
        // まず実際に表示されているバーの左右端を取得。
        const leftEdge = hasSidePanels
            ? bluePanel.getBoundingClientRect().right
            : mapPanel.getBoundingClientRect().right;
        const rightEdge = hasSidePanels
            ? redPanel.getBoundingClientRect().left
            : infoPanel.getBoundingClientRect().left;
        if (!Number.isFinite(leftEdge) || !Number.isFinite(rightEdge)) {
            positionCopyButton();
            return;
        }
        const gap = rightEdge - leftEdge;
        const commonShift = root.clientWidth / 2 - (leftEdge + rightEdge) / 2;
        let targetGap = Math.max(32, gap * 0.4);
        if (hasSidePanels) {
            let referenceGap = gap;
            let leftCounterWidth = 0;
            let rightCounterWidth = 0;
            if (scaleOnly || autoWins) {
                // 縮小専用・自動勝利数の時も、従来の手動Duels表示を基準に間隔計算。
                // 同じ描画フレーム中に元へ戻すため画面には切替が見えない。
                bluePanel.classList.remove('gg-party-scale-only', 'gg-party-auto-wins');
                redPanel.classList.remove('gg-party-scale-only', 'gg-party-auto-wins');
            }
            try {
                referenceGap = redPanel.getBoundingClientRect().left - bluePanel.getBoundingClientRect().right;
                leftCounterWidth = bluePanel.querySelector('.gg-win-control')?.getBoundingClientRect().width || 0;
                rightCounterWidth = redPanel.querySelector('.gg-win-control')?.getBoundingClientRect().width || 0;
            } finally {
                if (scaleOnly) {
                    bluePanel.classList.add('gg-party-scale-only');
                    redPanel.classList.add('gg-party-scale-only');
                }
                if (autoWins) {
                    bluePanel.classList.add('gg-party-auto-wins');
                    redPanel.classList.add('gg-party-auto-wins');
                }
            }
            // v2.0.7と同じ算法・基準幅。すべてのモードでDuelsの値を使用する。
            const minGap = Math.max(100, Math.min(180, root.clientWidth * 0.08));
            const outward = Math.max(55, Math.max(leftCounterWidth, rightCounterWidth) * 0.65);
            targetGap = Math.max(referenceGap, minGap) + 2 * outward;
        }
        const extra = (targetGap - gap) / 2;
        root.style.setProperty('--gg-party-hud-left-shift', `${(commonShift - extra).toFixed(1)}px`);
        root.style.setProperty('--gg-party-hud-right-shift', `${(commonShift + extra).toFixed(1)}px`);
        positionCopyButton();
    }

    function makeCounter(side) {
        const control = document.createElement('div');
        control.className = `gg-win-control gg-win-${side}`;

        const buttons = document.createElement('div');
        buttons.className = 'gg-win-buttons';

        for (const [sign, delta, label] of [
            ['+', 1, '勝ち数を1増やす'],
            ['−', -1, '勝ち数を1減らす'],
        ]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'gg-win-adjust';
            button.textContent = sign;
            button.title = `${side === 'blue' ? '青' : '赤'}：${label}`;
            button.setAttribute('aria-label', button.title);
            button.addEventListener('click', () => changeWins(side, delta));
            buttons.append(button);
        }

        const number = document.createElement('div');
        number.className = 'gg-win-number';
        number.textContent = '0';
        number.setAttribute('aria-label', side === 'blue' ? '青の勝ち数' : '赤の勝ち数');

        if (side === 'blue') {
            blueValue = number;
            control.append(buttons, number, makeScaleButton('blue'));  // 青：内側に縮小ボタン
            blueControl = control;
        } else {
            redValue = number;
            control.append(makeScaleButton('red'), number, buttons);  // 赤：内側に拡大ボタン
            redControl = control;
        }
        return control;
    }

    // 非表示ボタンはCopyの右隣に控えめに配置。隠したあとも同じ場所に残し、
    // 押すだけで再表示できる。サイズ変更・画面幅にも追従する。
    function positionHudVisibilityToggle() {
        const button = visibilityToggleButton;
        if (!button || !isHudPage()) return;
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        const w = button.offsetWidth || 27.5;
        const h = button.offsetHeight || 27.5;
        let left = Number.parseFloat(button.style.left);
        let top = Number.parseFloat(button.style.top);
        if (!hudHidden && copyButton && !copyButton.hidden) {
            const rect = copyButton.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
                left = rect.right + 6;
                if (left + w > vw - 4) left = rect.left - w - 6;
                top = rect.top + (rect.height - h) / 2;
            }
        }
        if (!Number.isFinite(left)) left = vw - w - 8;
        if (!Number.isFinite(top)) top = 6;
        button.style.left = `${Math.round(Math.max(4, Math.min(left, vw - w - 4)))}px`;
        button.style.top = `${Math.round(Math.max(2, Math.min(top, vh - h - 2)))}px`;
    }

    function setHudHidden(hidden) {
        if (hudHidden === Boolean(hidden)) return;
        if (!hidden) {
            hudHidden = false;
            document.documentElement.classList.remove('gg-party-hud-hidden');
        } else {
            // メインのHUDを隠す前に、再表示ボタンの位置を確定させる。
            positionHudVisibilityToggle();
            hudHidden = true;
            document.documentElement.classList.add('gg-party-hud-hidden');
        }
        if (visibilityToggleButton) {
            visibilityToggleButton.title = hudHidden ? 'HUDを再表示' : 'HUDを非表示';
            visibilityToggleButton.setAttribute('aria-label', visibilityToggleButton.title);
            visibilityToggleButton.setAttribute('aria-expanded', String(!hudHidden));
            visibilityToggleButton.classList.toggle('gg-party-hud-closed', hudHidden);
        }
        if (!hudHidden) centerHudGap();
        else positionHudVisibilityToggle();
    }

    function createHudVisibilityToggle() {
        visibilityToggleButton = document.createElement('button');
        visibilityToggleButton.id = 'gg-party-hud-toggle';
        visibilityToggleButton.type = 'button';
        visibilityToggleButton.title = 'HUDを非表示';
        visibilityToggleButton.setAttribute('aria-label', 'HUDを非表示');
        visibilityToggleButton.setAttribute('aria-expanded', 'true');
        // eye-off / eye。外部ライブラリ不要。
        visibilityToggleButton.innerHTML = `
            <svg class="gg-hud-hide-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3l18 18"/><path d="M10.6 5.1A10.7 10.7 0 0 1 12 5c5 0 9 4.2 10 7-0.5 1.4-2 3.3-4 4.8"/><path d="M6.2 6.4C4 7.8 2.5 10 2 12c1 2.8 5 7 10 7 1.5 0 2.9-.4 4.1-1"/><path d="M10 10a3 3 0 0 0 4 4"/></svg>
            <svg class="gg-hud-show-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>`;
        visibilityToggleButton.addEventListener('click', () => setHudHidden(!hudHidden));
        document.body.append(visibilityToggleButton);
        positionHudVisibilityToggle();
    }

    // ========== Game URL Copier ==========
    // 同じParty Lobbyにいる間、モード欄の外側（右隣）に置く。
    function positionCopyButton() {
        if (!copyButton || !infoPanel || !isHudPage() || infoPanel.style.display === 'none') return;
        const bounds = infoPanel.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;

        // 両パネルの上端と下端を揃える。DOM上の高さに同じscaleをかける。
        copyButton.style.top = `${bounds.top.toFixed(1)}px`;
        copyButton.style.left = `${(bounds.right + 8 * hudScale).toFixed(1)}px`;
        copyButton.style.height = `${infoPanel.offsetHeight}px`;
        positionCopyReminder();
        positionCopyMessage(); // サイズ変更・画面サイズ変更時も通知位置を追従
        positionHudVisibilityToggle();
    }

    // Copyの成功・エラー通知は画面右上固定ではなく、Copyボタンの直下に表示。
    function positionCopyMessage() {
        if (!copyMessage || copyMessage.hidden || !copyButton || copyButton.hidden) return;
        const buttonRect = copyButton.getBoundingClientRect();
        const messageRect = copyMessage.getBoundingClientRect();
        const margin = 8;
        const maxLeft = Math.max(margin, document.documentElement.clientWidth - messageRect.width - margin);
        const left = Math.max(margin, Math.min(buttonRect.left, maxLeft));
        copyMessage.style.left = `${Math.round(left)}px`;
        const reminderBottom = copyReminder && !copyReminder.hidden
            ? copyReminder.getBoundingClientRect().bottom : buttonRect.bottom;
        copyMessage.style.top = `${Math.round(reminderBottom + margin)}px`;
    }

    function positionCopyReminder() {
        if (!copyReminder || copyReminder.hidden || !copyButton || copyButton.hidden) return;
        const buttonRect = copyButton.getBoundingClientRect();
        const maxWidth = document.documentElement.clientWidth;
        const reminderWidth = copyReminder.getBoundingClientRect().width;
        const left = Math.max(8, Math.min(buttonRect.right - reminderWidth, maxWidth - reminderWidth - 8));
        copyReminder.style.left = `${Math.round(left)}px`;
        copyReminder.style.top = `${Math.round(buttonRect.bottom + 10)}px`;
    }

    function ensureCopyReminder() {
        if (copyReminder?.isConnected) return;
        copyReminder = document.createElement('div');
        copyReminder.id = 'gg-party-copy-reminder';
        copyReminder.setAttribute('role', 'status');
        copyReminder.textContent = '結果が出ました！旧ゲームURLを5分間コピーできます';
        copyReminder.hidden = true;
        document.body.append(copyReminder);
    }

    // 旧ゲームIDの失効10秒前は、吹き出しではなくCopyボタンの中で数える。
    function showCopyButtonCountdown(seconds = null) {
        if (!copyButton) return;
        const active = seconds !== null;
        copyButton.classList.toggle('gg-copy-expiry-countdown', active);
        if (copyButton.disabled) return; // コピー通信中のSearching...表示を優先
        const heading = copyButton.querySelector('.gg-party-copy-heading');
        const subheading = copyButton.querySelector('.gg-party-copy-subheading');
        if (!heading || !subheading) return;
        heading.textContent = active ? '残り' : 'Copy';
        subheading.textContent = active ? `${seconds}s` : 'Game URL';
    }

    function stopCopyReminder() {
        reminderUntil = 0;
        reminderPhase = null;
        copyButton?.classList.remove('gg-copy-highlight');
        showCopyButtonCountdown();
        if (copyReminder) copyReminder.hidden = true;
    }

    function updateCopyReminder(now = Date.now()) {
        if (!isHudPage() || !lastGameForCopy) {
            stopCopyReminder();
            return;
        }

        // 期限は旧IDが「消えた」と検知した瞬間から5分間。
        // 残り10秒は、結果直後の通知が終わっていても再度点滅する。
        const expiresAt = gameIdMissingSince ? gameIdMissingSince + COPY_GRACE_MS : 0;
        const remainingMs = expiresAt - now;
        const inFinalWindow = Boolean(gameIdMissingSince)
            && remainingMs > 0 && remainingMs <= COPY_EXPIRY_WARNING_MS;
        const showExpiry = inFinalWindow && !expiryReminderDismissed;
        const showResult = reminderUntil > now && reminderPhase === 'result';

        if (!showExpiry && !showResult) {
            if (reminderPhase !== null) stopCopyReminder();
            else if (copyReminder) copyReminder.hidden = true;
            return;
        }

        // 結果直後は点滅のみ。失効前10秒間は点滅＋ボタン内に残秒数を表示。
        copyButton?.classList.add('gg-copy-highlight');
        if (showExpiry) {
            reminderPhase = 'expiry';
            const seconds = Math.max(1, Math.ceil(remainingMs / 1000));
            showCopyButtonCountdown(seconds);
        } else {
            showCopyButtonCountdown();
        }
        if (copyReminder) copyReminder.hidden = true;
        positionCopyMessage();
    }

    function startResultCopyReminder(now) {
        if (!lastGameForCopy || remindedGameId === lastGameForCopy.lobbyId
            || copiedReminderGameId === lastGameForCopy.lobbyId) return;
        remindedGameId = lastGameForCopy.lobbyId;
        copiedReminderGameId = null;
        reminderPhase = 'result';
        reminderUntil = now + COPY_INITIAL_REMINDER_MS;
        updateCopyReminder(now);
    }

    function isBreakdownGameState(value) {
        return /(?:gamebreakdown|breakdown|results?|finished|completed|ended)/i.test(String(value || ''));
    }

    function isActiveGameState(value) {
        return /(?:ongoing|playing|inprogress|started)/i.test(String(value || ''));
    }

    // サーバーから取得したロビー情報を使い、現在ゲーム／5分保持を管理。
    // 取得要求が古いレスポンスで現在の状態を上書きしない。
    function observeCopyGame(info, requestStartedAt = Date.now()) {
        if (!info || requestStartedAt < lastCopyObservationAt) return;
        lastCopyObservationAt = requestStartedAt;
        const now = Date.now();
        const id = typeof info.lobbyId === 'string' && info.lobbyId ? info.lobbyId : null;
        const type = typeof info.gameType === 'string' && info.gameType ? info.gameType : null;
        const state = info.gameState || null;
        const resultScreen = isBreakdownGameState(state);

        if (id && type) {
            if (lastGameForCopy?.lobbyId !== id) {
                // 次のゲーム開始。5分経過前でも新IDを最優先して引き継ぐ。
                lastGameForCopy = { lobbyId: id, gameType: type };
                gameIdMissingSince = 0;
                remindedGameId = null;
                copiedReminderGameId = null;
                expiryReminderDismissed = false;
                stopCopyReminder();
            } else {
                lastGameForCopy = { lobbyId: id, gameType: type };
                gameIdMissingSince = 0;
            }
            if (resultScreen) startResultCopyReminder(now);
        } else if (lastGameForCopy && !gameIdMissingSince) {
            // 前の試合のIDが消えた瞬間から保持時間を測る。
            gameIdMissingSince = now;
            // GameBreakdown、またはOngoingの試合が終了してIDを失った場合だけ促す。
            if (resultScreen || isActiveGameState(previousGameState)
                || isBreakdownGameState(previousGameState)) startResultCopyReminder(now);
        }
        previousGameState = state;
        updateCopyReminder(now);
    }

    function getCachedCopyGame(now = Date.now()) {
        if (!lastGameForCopy) return null;
        if (!gameIdMissingSince) return { ...lastGameForCopy };
        return now - gameIdMissingSince < COPY_GRACE_MS ? { ...lastGameForCopy } : null;
    }

    function tickCopyGrace() {
        const now = Date.now();
        if (gameIdMissingSince && now - gameIdMissingSince >= COPY_GRACE_MS) {
            lastGameForCopy = null;
            gameIdMissingSince = 0;
            stopCopyReminder();
            expiryReminderDismissed = false;
        }
        updateCopyReminder(now);
    }

    function resetCopyGameTracking() {
        lastGameForCopy = null;
        gameIdMissingSince = 0;
        remindedGameId = null;
        copiedReminderGameId = null;
        expiryReminderDismissed = false;
        previousGameState = null;
        lastCopyObservationAt = -1;
        lastRolePollAt = 0;
        stopCopyReminder();
        if (copyMessage) copyMessage.hidden = true;
    }

    function extractGamePartyInfo(html) {
        if (!html) return null;
        // __NEXT_DATA__ のinitialPartyを優先し、対応できないHTMLのみ文字列抽出。
        try {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const party = parseParty(doc);
            if (party) {
                const lobbyId = typeof party.lobbyId === 'string' && party.lobbyId
                    ? party.lobbyId : null;
                const gameType = typeof party.gameType === 'string'
                    ? party.gameType : null;
                const gameState = typeof party.gameState === 'string'
                    ? party.gameState : null;
                if (lobbyId || gameType || gameState) return { lobbyId, gameType, gameState };
            }
        } catch (error) {
            console.debug('[GeoGuessr Party HUD] Could not parse game party data', error);
        }

        const lobbyMatch = html.match(/"lobbyId"\s*:\s*"([^"]+)"/)
            || html.match(/&quot;lobbyId&quot;\s*:\s*&quot;([^&]+)&quot;/);
        const typeMatch = html.match(/"gameType"\s*:\s*"([^"]+)"/)
            || html.match(/&quot;gameType&quot;\s*:\s*&quot;([^&]+)&quot;/);
        const stateMatch = html.match(/"gameState"\s*:\s*"([^"]+)"/)
            || html.match(/&quot;gameState&quot;\s*:\s*&quot;([^&]+)&quot;/);
        if (!lobbyMatch && !typeMatch && !stateMatch) return null;
        return { lobbyId: lobbyMatch?.[1] || null,
            gameType: typeMatch?.[1] || null, gameState: stateMatch?.[1] || null };
    }

    function makeGameUrl(gameType, lobbyId) {
        if (!lobbyId || !gameType) return null;
        const id = encodeURIComponent(lobbyId);
        switch (gameType) {
            case 'LiveChallenge':
                return `https://www.geoguessr.com/live-challenge/${id}`;
            case 'Duels':
            case 'TeamDuels':
                return `https://www.geoguessr.com/duels/${id}/summary`;
            case 'Bullseye':
                return `https://www.geoguessr.com/bullseye/${id}`;
            default:
                return null;
        }
    }

    async function fetchLobbyHtmlForCopy(url) {
        try {
            const response = await fetch(url, {
                credentials: 'include', cache: 'no-store', headers: { Accept: 'text/html' },
            });
            if (response.ok) return await response.text();
            console.debug('[GeoGuessr Party HUD] Copy fetch status:', response.status, url);
        } catch (error) {
            console.debug('[GeoGuessr Party HUD] Copy fetch failed:', url, error);
        }
        return null;
    }

    async function getPartyInfoForCopy() {
        const pageKey = getPageStateKey();
        const sourceUrl = getLobbySourceUrl();
        const requestStartedAt = Date.now();
        if (isBroadcast()) {
            // BroadcastのHTMLにはlobbyIdがない。既存のParty APIから取得する。
            try {
                const info = await fetchBroadcastParty(sourceUrl);
                if (!isHudPage() || getPageStateKey() !== pageKey) return null;
                observeCopyGame(info, requestStartedAt);
                return requestStartedAt < lastCopyObservationAt
                    ? getCachedCopyGame()
                    : (info?.lobbyId && info?.gameType ? info : getCachedCopyGame());
            } catch (error) {
                console.debug('[GeoGuessr Party HUD] Broadcast game URL fetch failed', error);
                return getCachedCopyGame();
            }
        }
        const html = await fetchLobbyHtmlForCopy(sourceUrl);
        if (!isHudPage() || getPageStateKey() !== pageKey) return null;
        let info = extractGamePartyInfo(html);
        if (info) observeCopyGame(info, requestStartedAt);
        // 同時実行中のポーリングが先に新ゲームを取得した場合、古い応答を使わない。
        if (requestStartedAt < lastCopyObservationAt) return getCachedCopyGame();
        if (info?.lobbyId && info?.gameType) return info;

        // canonicalが後から現れる場合はそのリンク先も調べる。
        if (isBareLobby() && html) {
            try {
                const doc = new DOMParser().parseFromString(html, 'text/html');
                const link = doc.querySelector('link[rel="canonical"][href]')?.getAttribute('href');
                if (link) {
                    const url = new URL(link, location.href);
                    if (url.origin === location.origin &&
                        /^\/(?:[a-z]{2}\/)?party\/lobby\/[^/]+\/?$/.test(url.pathname) &&
                        url.href !== sourceUrl) {
                        const canonicalStartedAt = Date.now();
                        const canonicalHtml = await fetchLobbyHtmlForCopy(url.href);
                        if (!isHudPage() || getPageStateKey() !== pageKey) return null;
                        const canonicalInfo = extractGamePartyInfo(canonicalHtml);
                        if (canonicalInfo) observeCopyGame(canonicalInfo, canonicalStartedAt);
                        if (canonicalStartedAt < lastCopyObservationAt) return getCachedCopyGame();
                        if (canonicalInfo?.lobbyId && canonicalInfo?.gameType) return canonicalInfo;
                        if (canonicalInfo) info = canonicalInfo;
                    }
                }
            } catch (error) {
                console.debug('[GeoGuessr Party HUD] Canonical for copy failed:', error);
            }
        }
        // サーバーから明示的にIDなしが返った場合は古いDOMを採用しない。
        // 直前のIDを使えるのは消失後5分以内だけ。
        const cached = getCachedCopyGame();
        if (cached) return cached;
        // HTML取得自体に失敗したときに限り、同一ロビーの初期DOMを見る。
        if (!html) {
            const domParty = parseParty(document);
            if (partyMatchesLobbyUrl(domParty, sourceUrl)) {
                const domInfo = domParty && {
                    lobbyId: typeof domParty.lobbyId === 'string' ? domParty.lobbyId : null,
                    gameType: domParty.gameType || null,
                    gameState: domParty.gameState || null,
                };
                if (domInfo?.lobbyId && domInfo?.gameType) return domInfo;
            }
        }
        return info;
    }

    function maskLobbyId(id) {
        if (!id) return '';
        if (id.includes('-')) {
            const first = id.split('-')[0];
            return first + id.slice(first.length).replace(/[0-9a-zA-Z]/g, '*');
        }
        return id.length > 8 ? id.slice(0, 8) + '*'.repeat(id.length - 8) : id;
    }

    function showCopyMessage(message, ok = true) {
        if (!copyMessage) {
            copyMessage = document.createElement('div');
            copyMessage.id = 'gg-party-copy-message';
            document.body.append(copyMessage);
        }
        copyMessage.textContent = message;
        copyMessage.classList.toggle('gg-copy-error', !ok);
        copyMessage.hidden = false;
        positionCopyMessage();
        clearTimeout(copyMessageTimeout);
        copyMessageTimeout = setTimeout(() => {
            if (copyMessage) copyMessage.hidden = true;
        }, 3500);
    }

    async function handleGameUrlCopy() {
        if (!copyButton || copyButton.disabled || !isHudPage()) return;
        copyButton.disabled = true;
        const heading = copyButton.querySelector('.gg-party-copy-heading');
        const subheading = copyButton.querySelector('.gg-party-copy-subheading');
        heading.textContent = 'Searching';
        subheading.textContent = '...';

        try {
            const info = await getPartyInfoForCopy();
            if (!info?.lobbyId) {
                showCopyMessage('lobbyIdが見つかりません。試合開始前の可能性があります。', false);
                return;
            }
            if (!info?.gameType) {
                showCopyMessage('gameTypeが見つかりませんでした', false);
                return;
            }
            const url = makeGameUrl(info.gameType, info.lobbyId);
            if (!url) {
                showCopyMessage(`未対応のモードです: ${info.gameType}`, false);
                return;
            }
            if (typeof GM_setClipboard === 'function') {
                GM_setClipboard(url, 'text');
            } else {
                await navigator.clipboard.writeText(url);
            }
            // コピー完了時は先に吹き出しを消し、完了通知をボタン直下に表示する。
            if (reminderPhase === 'expiry') {
                // 失効10秒前の通知もコピー完了後は再点滅させない。
                expiryReminderDismissed = true;
            }
            if (reminderPhase !== null) {
                copiedReminderGameId = info.lobbyId;
                stopCopyReminder();
            }
            showCopyMessage(`コピーしました (${info.gameType}): ${maskLobbyId(info.lobbyId)}`);
        } catch (error) {
            console.error('[GeoGuessr Party HUD] Copy failed:', error);
            showCopyMessage('ゲームURLのコピーに失敗しました', false);
        } finally {
            copyButton.disabled = false;
            // コピー中のSearching...から通常表示／残秒数表示へ復帰する。
            showCopyButtonCountdown(reminderPhase === 'expiry' && !expiryReminderDismissed
                ? Math.max(1, Math.ceil((gameIdMissingSince + COPY_GRACE_MS - Date.now()) / 1000))
                : null);
            updateCopyReminder();
        }
    }

    function createCopyButton() {
        copyButton = document.createElement('button');
        copyButton.id = 'gg-party-game-url-copy';
        copyButton.type = 'button';
        copyButton.title = 'ゲームURLをコピー (Live Challenge / Duels / Team Duels / Bullseye)';
        copyButton.setAttribute('aria-label', 'Copy Game URL');
        copyButton.innerHTML = '<span class="gg-party-copy-heading">Copy</span><span class="gg-party-copy-subheading">Game URL</span>';
        copyButton.addEventListener('click', handleGameUrlCopy);
        document.body.append(copyButton);
    }

    function ensurePanel() {
        if (!document.body) return;
        // BroadcastへのSPA遷移等で<head>が差し替わり、CSSだけ消えることがある。
        // 要素が残っていても、スタイルが切れたら毎回再接続する。
        if (hudStyles && !hudStyles.isConnected && document.head) {
            document.head.append(hudStyles);
        }
        if (mapPanel && infoPanel && bluePanel && redPanel && copyButton && visibilityToggleButton) {
            // Some GeoGuessr transitions replace the page DOM without a full reload.
            if (!infoPanel.isConnected) document.body.append(infoPanel);
            if (!mapPanel.isConnected) document.body.append(mapPanel);
            if (!bluePanel.isConnected) document.body.append(bluePanel);
            if (!redPanel.isConnected) document.body.append(redPanel);
            if (!copyButton.isConnected) document.body.append(copyButton);
            if (!visibilityToggleButton.isConnected) document.body.append(visibilityToggleButton);
            if (copyReminder && !copyReminder.isConnected) document.body.append(copyReminder);
            return;
        }

        const styles = document.createElement('style');
        styles.id = 'gg-party-map-info-styles';
        // スクリーンショットの HUD に合わせ、表示座標は viewport の割合(vw/vh)で指定。
        // Map above ROUND, settings above DAMAGE. Keep the center area clear.
        // Map box is anchored by its RIGHT edge and expands to the LEFT.
        // Units are viewport-relative for responsiveness (vw/vh).
        styles.textContent = `
            /* 小さな非表示/再表示ボタン。HUDを隠してもこのボタンだけは表示。 */
            #gg-party-hud-toggle {
                position: fixed;
                top: 7px;
                right: auto;
                left: calc(100vw - 36px);
                z-index: 2147483647;
                width: 27.5px;
                height: 27.5px;
                padding: 3.75px;
                border: 1px solid rgba(142,226,254,.35);
                border-radius: 6px;
                display: flex;
                align-items: center;
                justify-content: center;
                background: rgba(16,26,44,.84);
                color: #c1d5e6;
                cursor: pointer;
                opacity: .65;
                box-shadow: 0 2px 6px #0005;
            }
            #gg-party-hud-toggle:hover, #gg-party-hud-toggle:focus-visible,
            #gg-party-hud-toggle.gg-party-hud-closed { opacity: 1; border-color: #8ee2fe; }
            #gg-party-hud-toggle:focus-visible { outline: 2px solid #8ee2fe; outline-offset: 2px; }
            #gg-party-hud-toggle[hidden] { display: none !important; }
            #gg-party-hud-toggle svg { display: block; width: 17.5px; height: 17.5px; }
            #gg-party-hud-toggle .gg-hud-show-icon { display: none; }
            #gg-party-hud-toggle.gg-party-hud-closed .gg-hud-hide-icon { display: none; }
            #gg-party-hud-toggle.gg-party-hud-closed .gg-hud-show-icon { display: block; }
            /* 非表示中もポーリングを継続し、再表示時に最新情報を使う。 */
            .gg-party-hud-hidden #gg-party-map-panel,
            .gg-party-hud-hidden #gg-party-blue-panel,
            .gg-party-hud-hidden #gg-party-red-panel,
            .gg-party-hud-hidden #gg-party-details-panel,
            .gg-party-hud-hidden #gg-party-game-url-copy,
            .gg-party-hud-hidden #gg-party-copy-message,
            .gg-party-hud-hidden #gg-party-copy-reminder { display: none !important; }
            /* Copier: Mode / Time / HPのすぐ右に配置し、高さと倍率を共通化。 */
            #gg-party-game-url-copy {
                position: fixed;
                top: 0.7vh;
                left: 90vw;  /* 実際の位置はpositionCopyButtonで指定 */
                z-index: 2147483647;
                box-sizing: border-box;
                display: flex;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                gap: 2px;
                width: 64px;
                height: 42px; /* 実際の高さはinfoPanel.offsetHeightに同期 */
                padding: 2px 3px;
                border: 1px solid rgba(142, 226, 254, .5);
                border-radius: 8px;
                background: rgba(16, 26, 44, .90);
                color: #edf8ff;
                font-family: system-ui, sans-serif;
                text-align: center;
                cursor: pointer;
                white-space: nowrap;
                box-shadow: 0 3px 12px #0006;
                backdrop-filter: blur(4px);
                transform: scale(var(--gg-party-hud-scale, 1));
                transform-origin: left top;
            }
            #gg-party-game-url-copy[hidden] { display: none !important; }
            @keyframes gg-party-copy-pulse {
                0%, 100% { border-color: #8ee2fe; box-shadow: 0 0 4px #32ccfeaa, 0 0 10px #32ccfe55; }
                50% { border-color: #fff; box-shadow: 0 0 12px #32ccfe, 0 0 25px #0088ffaa; }
            }
            #gg-party-game-url-copy.gg-copy-highlight:not([hidden]) {
                animation: gg-party-copy-pulse 1.0s ease-in-out infinite;
                background: rgba(0, 75, 127, .95);
            }
            @media (prefers-reduced-motion: reduce) {
                #gg-party-game-url-copy.gg-copy-highlight { animation: none; border-color: #8ee2fe; box-shadow: 0 0 14px #32ccfe; }
            }
            #gg-party-copy-reminder {
                position: fixed;
                z-index: 2147483647;
                max-width: min(290px, calc(100vw - 16px));
                padding: 8px 10px;
                border: 1px solid #1f7a3f;
                border-radius: 7px;
                background: #1f7a3f;
                color: #fff;
                font-family: system-ui, sans-serif;
                font-size: clamp(11px, .9vw, 13px);
                line-height: 1.4;
                font-weight: 750;
                box-shadow: 0 4px 14px #0008;
                pointer-events: none;
            }
            #gg-party-copy-reminder::before {
                content: '';
                position: absolute;
                top: -6px;
                right: 18px;
                width: 10px;
                height: 10px;
                background: #1f7a3f;
                border-top: 1px solid #1f7a3f;
                border-left: 1px solid #1f7a3f;
                transform: rotate(45deg);
            }
            #gg-party-copy-reminder[hidden] { display: none !important; }
            #gg-party-game-url-copy:hover:not(:disabled) {
                background: rgba(0, 136, 255, .20);
                border-color: #8ee2fe;
            }
            #gg-party-game-url-copy:focus-visible { outline: 2px solid #8ee2fe; outline-offset: 2px; }
            #gg-party-game-url-copy:disabled { cursor: progress; opacity: .8; }
            .gg-party-copy-heading { font-size: 12px; line-height: 1.1; font-weight: 800; }
            .gg-party-copy-subheading { font-size: 10px; line-height: 1.1; font-weight: 700; }
            #gg-party-game-url-copy.gg-copy-expiry-countdown .gg-party-copy-heading {
                font-size: 11px;
                font-weight: 800;
                color: #f6fcff;
            }
            #gg-party-game-url-copy.gg-copy-expiry-countdown .gg-party-copy-subheading {
                font-size: 17px;
                font-weight: 900;
                font-variant-numeric: tabular-nums;
                color: #ffffff;
            }
            #gg-party-copy-message {
                position: fixed;
                left: 0;
                right: auto;
                top: 50px;
                z-index: 2147483647;
                max-width: min(300px, calc(100vw - 16px));
                padding: 6px 9px;
                border-radius: 6px;
                background: #1f7a3f;
                color: #fff;
                font-family: system-ui, sans-serif;
                font-size: 12px;
                line-height: 1.2;
                box-shadow: 0 2px 8px #0006;
                overflow-wrap: anywhere;
            }
            #gg-party-copy-message.gg-copy-error { background: #9b2c2c; }
            #gg-party-copy-message[hidden] { display: none !important; }
            @media (max-width: 720px) {
                #gg-party-game-url-copy { width: 56px; }
                .gg-party-copy-heading { font-size: 10px; }
                .gg-party-copy-subheading { font-size: 9px; }
            }
            #gg-party-map-panel,
            #gg-party-details-panel,
            #gg-party-blue-panel,
            #gg-party-red-panel {
                position: fixed;
                top: 0.7vh;
                bottom: auto;
                transform: scale(var(--gg-party-hud-scale, 1));
                z-index: 2147483647;
                box-sizing: border-box;
                display: flex;
                align-items: center;
                flex-wrap: nowrap;
                gap: 5px;
                padding: 5px 8px;
                border-radius: 8px;
                background: rgba(16, 26, 44, .90);
                color: #fff;
                font-family: system-ui, sans-serif;
                font-size: 13px;
                line-height: 1.25;
                box-shadow: 0 3px 12px #0006;
                backdrop-filter: blur(4px);
                white-space: nowrap;
            }
            #gg-party-details-panel {
                /* カウンター表示時は4パネルを一緒に水平移動 */
                left: calc(60vw + var(--gg-party-hud-right-shift, 0px));
                right: auto;
                transform-origin: left top;
                max-width: 29vw;
                flex-direction: column;
                align-items: stretch;
                gap: 6px;
            }
            #gg-party-top-row {
                display: flex;
                align-items: center;
                gap: 5px;
                min-width: 0;
            }
            #gg-party-map-panel {
                /* Anchor the RIGHT edge 40% of the viewport width from the right. */
                left: auto;
                right: calc(60vw - var(--gg-party-hud-left-shift, 0px));
                transform-origin: right top;
                width: max-content;
                max-width: 23vw;
                min-width: 0;
            }
            #gg-party-blue-panel.gg-party-hud-swapped { outline-color: #f48a95; }
            #gg-party-blue-panel {
                /* Map側の右隣、画面の中央寄り */
                left: calc(40vw + 8px + var(--gg-party-hud-left-shift, 0px));
                right: auto;
                transform-origin: left top;
                width: max-content;
                padding: 3px 6px;
            }
            #gg-party-red-panel {
                /* 赤カウンター → Reset → Mode / Time / HP */
                left: auto;
                right: calc(40vw + 8px - var(--gg-party-hud-right-shift, 0px));
                transform-origin: right top;
                width: max-content;
                /* 赤カウンターとResetを同じ高さに揃える */
                padding: 0;
                gap: 3px;
                align-items: stretch;
                background: transparent;
                box-shadow: none;
                backdrop-filter: none;
            }
            #gg-party-red-panel > .gg-win-control {
                padding: 3px 6px;
                border-radius: 8px;
                background: rgba(16, 26, 44, .90);
                box-shadow: 0 3px 12px #0006;
                backdrop-filter: blur(4px);
            }
            #gg-party-map-label {
                flex-shrink: 0;
                color: #fff;
                font-size: clamp(14px, 1.18vw, 20px);
                font-weight: 800;
            }
            #gg-party-map-link {
                display: block;
                min-width: 0;
                overflow: hidden;
                text-overflow: ellipsis;
                white-space: nowrap;
                color: #8ee2fe;
                font-size: clamp(14px, 1.18vw, 20px);
                font-weight: 800;
                line-height: 1.25;
                text-decoration: none;
            }
            #gg-party-details {
                display: flex;
                align-items: center;
                flex-wrap: nowrap;
                gap: 4px;
                min-width: 0;
                white-space: nowrap;
            }
            #gg-party-details > span {
                display: inline-flex;
                align-items: center;
                gap: 3px;
                padding: 2px 4px;
                border-radius: 999px;
                background: rgba(255,255,255,.08);
                white-space: nowrap;
            }
            #gg-party-details > span strong {
                font-size: 18px !important;
            }
            #gg-party-details > span span {
                font-size: 21px !important;
            }
            /* Duels系以外（Live Challenge / Bullseye等）では倍率変更の■だけ残す。 */
            #gg-party-blue-panel.gg-party-scale-only .gg-win-buttons,
            #gg-party-blue-panel.gg-party-scale-only .gg-win-number,
            #gg-party-red-panel.gg-party-scale-only .gg-win-buttons,
            #gg-party-red-panel.gg-party-scale-only .gg-win-number,
            #gg-party-red-panel.gg-party-scale-only #gg-party-win-actions { display: none !important; }
            #gg-party-blue-panel.gg-party-scale-only,
            #gg-party-red-panel.gg-party-scale-only > .gg-win-control { padding: 5px 6px; }
            #gg-party-blue-panel.gg-party-scale-only .gg-party-scale-button,
            #gg-party-red-panel.gg-party-scale-only .gg-party-scale-button {
                flex: 0 0 18px;
                width: 18px;
                height: 24px;
                color: rgba(255, 255, 255, .42);
            }
            /* Auto: 非表示の＋／−とResetが占めていた空白を取り除く。
               auto用のコンパクトな幅で表示し、Manual時は通常のレイアウトに戻す。 */
            #gg-party-blue-panel.gg-party-auto-wins .gg-win-buttons,
            #gg-party-red-panel.gg-party-auto-wins .gg-win-buttons,
            #gg-party-red-panel.gg-party-auto-wins #gg-party-win-reset {
                display: none !important;
            }
            /* 数字・倍率ボタンも外枠内に寄せ、Auto中は余分な左右余白を持たせない。 */
            #gg-party-blue-panel.gg-party-auto-wins:not(.gg-party-scale-only) { padding: 3px 4px; }
            #gg-party-red-panel.gg-party-auto-wins:not(.gg-party-scale-only) { gap: 2px; }
            #gg-party-red-panel.gg-party-auto-wins:not(.gg-party-scale-only) > .gg-win-control { padding: 3px 4px; }
            /* Reset / Auto切替を1つの枠にまとめる。入れ子ボタンにはしない。 */
            #gg-party-win-actions {
                display: flex;
                flex: 0 0 auto;
                align-self: stretch;
                align-items: stretch;
                justify-content: center;
                gap: 0;
                padding: 1px;
                border: 1px solid rgba(255,255,255,.28);
                border-radius: 6px;
                background: rgba(16,26,44,.90);
                box-shadow: 0 3px 12px #0006;
                backdrop-filter: blur(4px);
                box-sizing: border-box;
            }
            /* Auto: 切替操作枠を鉛筆アイコン1個にフィットさせる。
               Manualへ切り替えるとResetと循環アイコンの連結枠に戻る。 */
            #gg-party-red-panel.gg-party-auto-wins #gg-party-win-actions {
                align-self: center;
                align-items: center;
                padding: 1px;
                gap: 0;
            }
            #gg-party-red-panel.gg-party-auto-wins #gg-party-win-mode {
                border-left: 0;
                border-radius: 4px;
            }
            /* モード切替アイコンはどの状態でも同じサイズ。 */
            #gg-party-win-mode {
                display: inline-flex;
                flex: 0 0 27.5px;
                align-self: center;
                justify-content: center;
                align-items: center;
                box-sizing: border-box;
                width: 27.5px;
                height: 27.5px;
                min-width: 27.5px;
                padding: 4px;
                margin: 0;
                background: rgba(142,226,254,.06);
                border: 0;
                border-left: 1px solid rgba(142,226,254,.24);
                border-radius: 3px;
                color: #8ee2fe;
                cursor: pointer;
            }
            #gg-party-win-mode svg { display: block; width: 17px; height: 17px; flex: 0 0 17px; }
            #gg-party-win-mode .gg-mode-auto-icon { display: none; }
            #gg-party-win-mode.gg-win-manual-active .gg-mode-manual-icon { display: none; }
            #gg-party-win-mode.gg-win-manual-active .gg-mode-auto-icon { display: block; }
            #gg-party-win-mode:hover { background: rgba(0,136,255,.23); }
            #gg-party-win-mode:focus-visible { outline: 2px solid #8ee2fe; outline-offset: 1px; }
            #gg-party-blue-panel[hidden],
            #gg-party-red-panel[hidden] { display: none !important; }
            .gg-win-control {
                display: flex;
                align-items: center;
                flex: 0 0 auto;
                gap: 3px;
            }
            .gg-win-buttons {
                display: flex;
                flex-direction: column;
                gap: 1px;
            }
            .gg-win-adjust {
                width: clamp(20px, 1.55vw, 27px);
                height: clamp(13px, 0.97vw, 17px);
                border: 0;
                border-radius: 5px;
                color: #fff;
                font-weight: 800;
                font-size: clamp(11px, .85vw, 14px);
                line-height: 1;
                padding: 0;
                cursor: pointer;
            }
            .gg-win-blue .gg-win-adjust { background: #0088ff; }
            .gg-win-red .gg-win-adjust { background: #d94554; }
            .gg-win-adjust:hover { filter: brightness(1.18); }
            .gg-win-adjust:active { transform: translateY(1px); }
            .gg-win-adjust:focus-visible, #gg-party-win-reset:focus-visible {
                outline: 2px solid #8ee2fe;
                outline-offset: 2px;
            }
            /* 数字の内側（中央側）に置く、透明な倍率ボタン */
            .gg-party-scale-button {
                display: inline-flex;
                align-items: center;
                justify-content: center;
                flex: 0 0 16px;
                width: 16px;
                height: 22px;
                padding: 0;
                border: 1px solid transparent;
                border-radius: 4px;
                background: transparent;
                color: rgba(255,255,255,.16);
                font-family: system-ui, sans-serif;
                font-size: 11px;
                line-height: 1;
                cursor: pointer;
            }
            .gg-party-scale-blue { cursor: zoom-out; }
            .gg-party-scale-red { cursor: zoom-in; }
            .gg-party-scale-blue:hover:not(:disabled),
            .gg-party-scale-blue:focus-visible {
                color: #8ee2fe;
                background: rgba(0,136,255,.24);
                border-color: rgba(50,204,254,.5);
            }
            .gg-party-scale-red:hover:not(:disabled),
            .gg-party-scale-red:focus-visible {
                color: #ffafbb;
                background: rgba(217,69,84,.25);
                border-color: rgba(244,138,149,.55);
            }
            .gg-party-scale-button:disabled { opacity: .3; cursor: default; }
            .gg-party-scale-button:focus-visible {
                outline: 2px solid #fff;
                outline-offset: 1px;
            }
            .gg-win-number {
                display: flex;
                align-items: center;
                justify-content: center;
                /* Auto / Manualで数値の桁数が変わっても、通常の値では幅を固定する。 */
                width: clamp(38px, 2.7vw, 52px);
                min-width: clamp(38px, 2.7vw, 52px);
                box-sizing: border-box;
                white-space: nowrap;
                height: clamp(28px, 2.35vw, 41px);
                padding: 0 4px;
                border: 1px solid;
                border-radius: 7px;
                font-size: clamp(15px, 1.3vw, 23px);
                font-weight: 850;
                font-variant-numeric: tabular-nums;
            }
            .gg-win-number.gg-win-long-value { font-size: clamp(10px, 0.95vw, 16px); }
            .gg-win-blue .gg-win-number {
                background: rgba(0, 136, 255, .24);
                border-color: #32ccfe;
                color: #8ee2fe;
            }
            .gg-win-red .gg-win-number {
                background: rgba(217, 69, 84, .24);
                border-color: #f48a95;
                color: #ff9ea7;
            }
            #gg-party-win-reset {
                display: flex;
                flex: 0 0 auto;
                flex-direction: column;
                align-items: center;
                justify-content: center;
                align-self: stretch;
                gap: 1px;
                min-width: 0;
                padding: 2px 6px;
                margin: 0;
                border: 0;
                border-radius: 4px;
                background: transparent;
                color: #e2edf8;
                cursor: pointer;
                white-space: nowrap;
            }
            #gg-party-win-reset .gg-reset-heading {
                font-size: clamp(9px, .67vw, 11px);
                font-weight: 800;
                line-height: 1.2;
            }
            #gg-party-win-reset .gg-reset-score {
                font-size: clamp(10px, .75vw, 12px);
                font-weight: 750;
                line-height: 1.2;
                font-variant-numeric: tabular-nums;
            }
            #gg-party-win-reset:hover { background: rgba(255,255,255,.17); }
            @media (max-width: 1100px) {
                #gg-party-red-panel { gap: 2px; }
                .gg-win-control { gap: 2px; }
                #gg-party-win-reset { padding: 2px 5px; }
            }
            /* Browser-style icon button. No external icon fonts required. */
            #gg-party-refresh {
                display: inline-flex;
                justify-content: center;
                align-items: center;
                flex: 0 0 auto;
                width: 28px;
                height: 28px;
                padding: 4px;
                border: 0;
                border-radius: 6px;
                color: #9d8bd5;
                background: transparent;
                cursor: pointer;
            }
            #gg-party-refresh svg {
                display: block;
                width: 19px;
                height: 19px;
                stroke: currentColor;
            }
            #gg-party-refresh:hover {
                color: #b6a4ee;
                background: rgba(255, 255, 255, .10);
            }
            #gg-party-refresh:focus-visible {
                outline: 2px solid #8ee2fe;
                outline-offset: 2px;
            }
            /* 幅が小さい画面では各ラベルを省略し、1行を維持 */
            @media (max-width: 1100px) {
                #gg-party-details-panel { max-width: 27vw; padding: 4px 5px; gap: 3px; }
                #gg-party-map-panel { max-width: 22vw; padding: 4px 5px; }
                #gg-party-blue-panel { left: calc(40vw + 6px + var(--gg-party-hud-left-shift, 0px)); padding: 3px 5px; }
                #gg-party-red-panel { right: calc(40vw + 6px - var(--gg-party-hud-right-shift, 0px)); }
                #gg-party-red-panel > .gg-win-control { padding: 3px 5px; }
                #gg-party-details { gap: 3px; }
                #gg-party-details > span { padding: 2px 3px; }
                #gg-party-details > span strong { display: none; }
                #gg-party-details > span span { font-size: 11px !important; }
                #gg-party-refresh { width: 26px; height: 26px; padding: 3px; }
            }
            @media (max-width: 720px) {
                #gg-party-details-panel { max-width: 31vw; }
                #gg-party-map-panel { max-width: 24vw; }
                #gg-party-blue-panel { left: calc(40vw + 4px + var(--gg-party-hud-left-shift, 0px)); }
                #gg-party-red-panel { right: calc(40vw + 4px - var(--gg-party-hud-right-shift, 0px)); }
                #gg-party-map-link, #gg-party-map-label { font-size: 13px; }
                #gg-party-details-panel, #gg-party-map-panel, #gg-party-blue-panel, #gg-party-red-panel { top: 0.3vh; }
                #gg-party-refresh { width: 24px; height: 24px; padding: 3px; }
                #gg-party-refresh svg { width: 17px; height: 17px; }
            }
        `;
        hudStyles = styles;
        document.head.append(styles);

        // ROUND 表示の上：マップ名（ラベルとリンクを1行に表示）。
        mapPanel = document.createElement('div');
        mapPanel.id = 'gg-party-map-panel';
        const mapLabel = document.createElement('span');
        mapLabel.id = 'gg-party-map-label';
        mapLabel.textContent = 'Map:';
        mapLink = document.createElement('a');
        mapLink.id = 'gg-party-map-link';
        mapLink.textContent = 'Loading map...';
        mapLink.target = '_blank';
        mapLink.rel = 'noopener noreferrer';
        mapPanel.append(mapLabel, mapLink);

        // Map表示の右側に青カウンターを独立表示。
        bluePanel = document.createElement('div');
        bluePanel.id = 'gg-party-blue-panel';
        bluePanel.hidden = true;
        bluePanel.append(makeCounter('blue'));

        // Mode/Time/HPの左側に、赤カウンターと専用Resetを並べる。
        // 既存の丸い更新ボタンとはイベント・状態を共有しない。
        redPanel = document.createElement('div');
        redPanel.id = 'gg-party-red-panel';
        redPanel.hidden = true;
        redPanel.append(makeCounter('red'));

        const reset = document.createElement('button');
        reset.id = 'gg-party-win-reset';
        reset.type = 'button';
        reset.title = '青と赤の勝ち数を両方0に戻す';
        reset.setAttribute('aria-label', reset.title);
        reset.innerHTML = '<span class="gg-reset-heading">Reset</span><span class="gg-reset-score">↺ 0–0</span>';
        reset.addEventListener('click', resetWins);
        winResetButton = reset;

        // ResetとAuto/Manual切替を連結してひとつの操作枠にする。
        // 両者は独立したbutton要素とし、Reset押下とモード変更を混同しない。
        // 常にMode側に置き、赤チーム参加中に左右が反転しても位置は変えない。
        winModeToggleButton = document.createElement('button');
        winModeToggleButton.id = 'gg-party-win-mode';
        winModeToggleButton.type = 'button';
        // アイコンは「切替先」を示す: 鉛筆→Manual、循環矢印→Auto。
        winModeToggleButton.innerHTML = `
            <svg class="gg-mode-manual-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/></svg>
            <svg class="gg-mode-auto-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 7v5h-5"/><path d="M20 12a8 8 0 1 0-2.5 5.7"/></svg>`;
        winModeToggleButton.addEventListener('click', toggleWinDisplayMode);
        winActionsGroup = document.createElement('div');
        winActionsGroup.id = 'gg-party-win-actions';
        winActionsGroup.append(reset, winModeToggleButton);
        redPanel.append(winActionsGroup);
        updateWinModeUi();

        // DAMAGE 表示の上：モード・時間・HP・更新ボタンをすべて同じ行に置く。
        infoPanel = document.createElement('div');
        infoPanel.id = 'gg-party-details-panel';
        const topRow = document.createElement('div');
        topRow.id = 'gg-party-top-row';
        details = document.createElement('div');
        details.id = 'gg-party-details';

        const refresh = document.createElement('button');
        refresh.id = 'gg-party-refresh';
        refresh.type = 'button';
        refresh.title = 'Refresh lobby settings';
        refresh.setAttribute('aria-label', 'Refresh lobby settings');
        // Single circular-arrow icon similar to a browser's Reload button.
        const svgNS = 'http://www.w3.org/2000/svg';
        const refreshIcon = document.createElementNS(svgNS, 'svg');
        refreshIcon.setAttribute('viewBox', '0 0 24 24');
        refreshIcon.setAttribute('fill', 'none');
        refreshIcon.setAttribute('stroke-width', '2');
        refreshIcon.setAttribute('stroke-linecap', 'round');
        refreshIcon.setAttribute('stroke-linejoin', 'round');
        refreshIcon.setAttribute('aria-hidden', 'true');
        const refreshPath = document.createElementNS(svgNS, 'path');
        refreshPath.setAttribute('d', 'M20 7v5h-5 M20 12a8 8 0 1 0-2.5 5.7');
        refreshIcon.append(refreshPath);
        refresh.append(refreshIcon);
        refresh.addEventListener('click', () => update(true));

        topRow.append(details, refresh);

        // 設定表示は1行だけ。ResetとAuto切替は同じ操作枠にまとめて赤パネル右端へ。
        infoPanel.append(topRow);
        document.body.append(infoPanel, mapPanel, bluePanel, redPanel);
        createCopyButton();
        createHudVisibilityToggle();
        loadWins();
        updateScaleControls();
        applyHudScale();
    }

    // GeoGuessr stores time limits in different fields depending on game type.
    // Duels uses maxRoundTime; Live Challenge / Bullseye use roundTime.
    function getRoundTime(settings, gameType) {
        if (gameType === 'Duels' || gameType === 'TeamDuels') {
            return settings.maxRoundTime ?? settings.roundTime ?? '?';
        }
        return settings.roundTime ?? settings.maxRoundTime ?? '?';
    }

    // 時間表示はすべて秒（s）に統一する。0は無制限で「∞」のみを表示。
    // 設定値が未取得の場合は「?」とし、「?s」などの誤表記を避ける。
    function formatRoundTime(settings, gameType) {
        const seconds = getRoundTime(settings, gameType);
        if (seconds === 0 || seconds === '0' || seconds === '∞') return '∞';
        if (seconds === '?' || seconds === null || seconds === undefined || seconds === '') return '?';
        const value = Number(seconds);
        if (value === 0) return '∞';
        return Number.isFinite(value) && value > 0 ? `${value}s` : '?';
    }

    function renderDetails(settings, gameType) {
        details.replaceChildren();

        const items = [
            ['Mode', getMode(settings)],
            ['Time', formatRoundTime(settings, gameType)],
            ['HP', `${settings.initialHealth ?? '?'}`],
        ];

        for (const [label, value] of items) {
            const item = document.createElement('span');
            // Modeはラベルを省略して NM / NMPZ / Move など値だけ表示する。
            // TimeとHPは従来通りラベル付き。
            if (label !== 'Mode') {
                const labelNode = document.createElement('strong');
                labelNode.textContent = `${label}:`;
                labelNode.style.cssText = 'font-size:12px;color:#bcd6eb;';
                item.append(labelNode);
            }

            const valueNode = document.createElement('span');
            valueNode.textContent = value;
            valueNode.style.cssText = 'font-size:14px;font-weight:700;color:#fff;';

            item.append(valueNode);
            details.append(item);
        }
        positionCopyButton();
    }

    function showMapName(mapId, name) {
        if (!isHudPage() || displayedMapId !== mapId || !mapLink) return;
        const label = name === 'Unknown' ? `${mapId} (name unknown)` : name;
        if (mapLink.textContent !== label) mapLink.textContent = label;
        mapLink.title = label;
        centerHudGap(); // 名前の幅が変わったらコピー用ボタンも含めて位置補正
    }

    function refreshMapNameIfNeeded(mapId, force = false) {
        const now = Date.now();
        const cached = mapNameCache.get(mapId);
        if (cached && !force && now < cached.nextRefreshAt) return;
        if (mapNameRequests.has(mapId)) return;
        const sourceKey = getPageStateKey();
        const promise = fetchMapName(mapId).then(name => {
            mapNameCache.set(mapId, {
                name,
                nextRefreshAt: Date.now() + (name === 'Unknown' ? MAP_NAME_RETRY_MS : MAP_NAME_REFRESH_MS),
            });
            if (getPageStateKey() === sourceKey) showMapName(mapId, name);
        }).catch(error => {
            console.debug('[GeoGuessr Party HUD] Map name refresh failed', error);
            mapNameCache.set(mapId, { name: 'Unknown', nextRefreshAt: Date.now() + MAP_NAME_RETRY_MS });
        }).finally(() => mapNameRequests.delete(mapId));
        mapNameRequests.set(mapId, promise);
    }

    function syncPartySettings(party, requestedAt = Date.now(), forceMapName = false) {
        const settings = party?.gameSettings;
        if (!settings?.mapSlug || !isHudPage() || !mapPanel || !infoPanel) return false;
        // 古いリクエストによって新しい設定が巻き戻らないようにする。
        if (requestedAt < lastSettingsObservationAt) return true;
        lastSettingsObservationAt = requestedAt;
        if (isBroadcast()) {
            const joinCode = party?.joinCode?.code;
            if (typeof joinCode === 'string' && joinCode) {
                broadcastJoinCode = joinCode;
                loadWins();
            }
        }

        const mapId = String(settings.mapSlug);
        const signature = JSON.stringify([
            party.gameType, mapId, settings.forbidMoving, settings.forbidZooming,
            settings.forbidRotating, settings.roundTime, settings.maxRoundTime, settings.initialHealth,
        ]);
        const mapChanged = displayedMapId !== mapId;
        const settingsChanged = presentedSettingsSignature !== signature;
        if (settingsChanged) {
            displayedMapId = mapId;
            presentedSettingsSignature = signature;
            mapLink.href = `https://www.geoguessr.com/maps/${encodeURIComponent(mapId)}`;
            if (mapChanged) {
                const cached = mapNameCache.get(mapId);
                mapLink.textContent = cached ? (cached.name === 'Unknown' ? `${mapId} (name unknown)` : cached.name) : 'Loading map...';
                mapLink.title = mapLink.textContent;
            }
            renderDetails(settings, party.gameType);
            showWinsForParty(party);
            centerHudGap();
        } else if (bluePanel && !bluePanel.hidden) {
            // ゲーム設定が変わらなくても、対戦参加者の所属チームは変わりうる。
            applyCounterRole(party);
        }
        // モード表示や参加状態が変わらなくてもvictoriesは試合結果ごとに増える。
        // そのため毎回のロビーポーリングから勝ち数を取り込む。
        observeAutomaticWins(party);
        // 毎回のロビー情報取得ではマップ名APIを叩かず、ID変更時や期限後のみ。
        refreshMapNameIfNeeded(mapId, forceMapName);
        return true;
    }

    async function update(forceFresh = false) {
        const current = ++requestVersion;
        const pageKey = getPageStateKey();
        const requestStartedAt = Date.now();
        ensurePanel();
        if (!mapPanel || !infoPanel || !isHudPage()) return;
        mapPanel.style.display = 'flex';
        infoPanel.style.display = 'flex';
        copyButton.hidden = false;
        positionCopyButton();
        if (!presentedSettingsSignature) {
            mapLink.removeAttribute('href');
            mapLink.textContent = 'Loading...';
            details.textContent = '';
        }
        loadWins();

        try {
            const sourceUrl = getLobbySourceUrl();
            const initialParty = (!forceFresh && location.href === initialUrl)
                ? parseParty(document) : null;
            const party = partyMatchesLobbyUrl(initialParty, sourceUrl)
                ? initialParty : await fetchLatestParty(sourceUrl);

            if (current !== requestVersion || !isHudPage() || getPageStateKey() !== pageKey) return;
            observeCopyGame(party, requestStartedAt);
            if (!party?.gameSettings?.mapSlug) {
                if (isBareLobby() && !getCanonicalLobbyUrl()) {
                    mapLink.textContent = 'No lobby selected';
                    mapLink.title = 'Join or create a lobby to view map settings';
                    details.textContent = 'Join or create a lobby';
                    showWinsForParty(null);
                    return;
                }
                throw new Error('Could not get mapSlug from lobby');
            }
            syncPartySettings(party, requestStartedAt, forceFresh);
        } catch (error) {
            if (current !== requestVersion || !isHudPage() || getPageStateKey() !== pageKey) return;
            // 一時的なHTTP失敗時は最後に正常取得した設定を残す。
            if (!presentedSettingsSignature) {
                mapLink.textContent = 'Map unavailable';
                mapLink.title = error.message;
                details.textContent = error.message;
            }
            console.warn('[GeoGuessr Map Info]', error);
        }
    }

    function checkLocation() {
        if (!document.body) return;
        ensurePanel();
        if (!isHudPage()) {
            if (mapPanel) mapPanel.style.display = 'none';
            if (infoPanel) infoPanel.style.display = 'none';
            if (bluePanel) bluePanel.hidden = true;
            if (redPanel) redPanel.hidden = true;
            if (copyButton) copyButton.hidden = true;
            if (copyMessage) copyMessage.hidden = true;
            if (visibilityToggleButton) visibilityToggleButton.hidden = true;
            if (hudHidden) setHudHidden(false); // 次のLobbyでは最初から表示
            resetCopyGameTracking();
            setCounterSwapped(false);
            centerHudGap();
            lastUrl = location.href;
            requestVersion++;
            return;
        }
        if (copyButton) copyButton.hidden = false;
        if (visibilityToggleButton) visibilityToggleButton.hidden = false;
        positionCopyButton();
        const pageStateKey = getPageStateKey();
        if (pageStateKey !== lastUrl) {
            lastUrl = pageStateKey;
            resetCopyGameTracking(); // 新ロビー／Broadcastへ古いゲームIDを持ち越さない
            broadcastJoinCode = '';
            presentedSettingsSignature = null;
            displayedMapId = null;
            lastSettingsObservationAt = -1;
            winDisplayMode = 'auto'; // 新しいロビーでは自動表示に戻す
            latestAutomaticWins = { blue: null, red: null };
            updateWinModeUi();
            loadWins();
            showWinsForParty(null); // 新ロビー判定までいったん非表示
            update(location.href !== initialUrl);
        }
        pollPartyState();
        tickCopyGrace();
    }

    hudScale = readHudScale();
    if (isHudPage()) {
        console.info('[GeoGuessr Party HUD v2.0.21] started:',
            isBroadcast() ? 'Broadcast' : 'Party Lobby');
    }
    checkLocation();
    window.addEventListener('resize', centerHudGap);
    setInterval(checkLocation, 1000);
})();
