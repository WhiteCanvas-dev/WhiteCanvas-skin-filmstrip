// ── 一覧（行の仮想スクロール） ─────────────────────────────────
// 行の高さは一定なので、位置は掛け算で出す。描くのは見えている行とその上下の少しだけ（何十万件でも DOM は増えない）

// 行の高さ（px。コマの上下の余白を含む）。設定で S / M / L のほかに数値でも決められる
const ROW_H_MIN = 96      // S（コマ 72px）。これより低いと名前・長さ・日付が入らない
const ROW_H_MAX = 300     // コマ 276px
const ROW_H_DEFAULT = 132 // M
// 以前の設定（s / m / l の文字）を読めるように
const ROW_H_LEGACY = { s: 96, m: 132, l: 168 }
// 行の上下の余白（コマの上と下）
const ROW_PAD = 12
// 情報の欄の詰め方を切り替える、コマの高さの境目。低い行はパスを出さず、高い行は名前を 2 行まで
const COMPACT_FRAME_H = 100
const TALL_FRAME_H = 140
// 見えている範囲の上下に余分に描く行の数
const OVERSCAN = 3
// 行の左右の余白・帯と情報の間・コマどうしの隙間（01-list.css と同じ値）
const ROW_PAD_X = 20
const STRIP_GAP = 20
const FRAME_GAP = 2
// サムネイルと「同じ位置」とみなすコマの時刻の差（秒）
const DUPLICATE_FRAME_SEC = 1

const scrollTop = ref(0)
const viewH = ref(0)
const listW = ref(0)
let _scrollEl = null
let _rootEl = null
let _resizeObserver = null
let _scrollRaf = 0

// 設定の値を範囲に収める（数値の欄は範囲の外も打てるので、ここで丸める）
const rowHeight = computed(function () {
  const raw = skinSettings.row_height
  const n = typeof raw === 'string' && ROW_H_LEGACY[raw] ? ROW_H_LEGACY[raw] : Number(raw)
  if (!Number.isFinite(n)) return ROW_H_DEFAULT
  return Math.round(Math.min(ROW_H_MAX, Math.max(ROW_H_MIN, n)))
})
const frameH = computed(function () { return rowHeight.value - ROW_PAD * 2 })
// 情報の欄の詰め方（s = パスを出さない / m / l = 名前を 2 行まで）。CSS の .fs-root--s / --l
const rowSize = computed(function () {
  return frameH.value < COMPACT_FRAME_H ? 's' : frameH.value >= TALL_FRAME_H ? 'l' : 'm'
})
const frameW = computed(function () { return Math.round(frameH.value * 16 / 9) })

// ファイル名の位置（right = 情報の欄の中 / top・bottom = 帯の上か下に、行の幅いっぱい）・文字の大きさ・行数
const NAME_FONT_MIN = 11
const NAME_FONT_MAX = 24
const NAME_FONT_DEFAULT = 13.5
const NAME_LINE_RATIO = 1.35 // 01-list.css の名前の line-height と同じ
const NAME_BAR_GAP = 8       // 名前の帯とコマの間（.fs-row の gap と同じ）
const namePos = computed(function () {
  const v = skinSettings.name_position
  return v === 'top' || v === 'bottom' ? v : 'right'
})
const nameFont = computed(function () {
  const n = Number(skinSettings.name_font_size)
  if (!Number.isFinite(n) || n <= 0) return NAME_FONT_DEFAULT
  return Math.min(NAME_FONT_MAX, Math.max(NAME_FONT_MIN, n))
})
// 名前の帯の高さ（上 / 下のとき）。行の高さは全部の行で同じにするので、短い名前の行でも設定の行数ぶんを取る
// 右の欄（長さ・解像度・日付・パス・タグ）の文字の大きさ。名前とは別に決める。CSS は em で従い、タグの大きさはここで出す
const INFO_FONT_MIN = 10
const INFO_FONT_MAX = 18
const INFO_FONT_DEFAULT = 12
const infoFont = computed(function () {
  const n = Number(skinSettings.info_font_size)
  if (!Number.isFinite(n) || n <= 0) return INFO_FONT_DEFAULT
  return Math.max(INFO_FONT_MIN, Math.min(INFO_FONT_MAX, n))
})
const infoScale = computed(function () { return infoFont.value / INFO_FONT_DEFAULT })
// 上 / 下で、幅に収まらない名前の出し方。省略（1 行）か、2 行まで折り返すか。行の高さは全行で同じなので、折り返すなら全行に 2 行ぶんを取る
const nameWrap = computed(function () { return skinSettings.name_overflow === 'wrap' })
const nameLines = computed(function () { return nameWrap.value ? 2 : 1 })
const nameBarH = computed(function () {
  return namePos.value === 'right' ? 0 : Math.ceil(nameFont.value * NAME_LINE_RATIO * nameLines.value)
})
// 名前を帯の上か下に出していて、右の欄に出すものが 1 つも無ければ、欄を畳んで帯を幅いっぱいにする
const infoHidden = computed(function () {
  return namePos.value !== 'right'
    && skinSettings.show_stats === false && skinSettings.show_resolution === false
    && skinSettings.show_view_count === false
    && skinSettings.show_dates === false && skinSettings.show_path === false
    && skinSettings.show_rating === false && skinSettings.show_tags === false
})
// スキンの根に渡す CSS 変数（名前の文字の大きさ・行数・帯の高さ）
const rootStyle = computed(function () {
  return {
    '--fs-name-size': nameFont.value + 'px', '--fs-name-bar-h': nameBarH.value + 'px',
    '--fs-info-size': infoFont.value + 'px', '--fs-tag-h': tagLineH.value + 'px', '--fs-tag-max-w': tagMaxW.value + 'px',
  }
})
// 行の高さ = 設定の「行の高さ」（コマと上下の余白）+ 名前の帯
const rowH = computed(function () { return rowHeight.value + (nameBarH.value > 0 ? nameBarH.value + NAME_BAR_GAP : 0) })
const totalH = computed(function () { return provTotal.value * rowH.value })

// 情報の欄の幅（一覧の幅の 2 割ほど。帯を広く取る。名前は 2 行まで折り返す）
const infoW = computed(function () { return Math.round(Math.max(200, Math.min(320, listW.value * 0.2))) })
// 帯の枠は、情報の欄を除いた残りの幅いっぱい（コマ 1 枚分は必ず取る）。コマの数に上限は置かない
// （利用者が選ぶモードで最大 12 まで選べる）。枠に入らないコマは横に送って見る（02-frames.js）
const stripW = computed(function () {
  return Math.max(frameW.value, listW.value - ROW_PAD_X * 2 - (infoHidden.value ? 0 : STRIP_GAP + infoW.value))
})
// コマを全部並べた幅が枠より広いか
function framesOverflow(n) {
  return n > 0 && n * (frameW.value + FRAME_GAP) - FRAME_GAP > stripW.value + 1
}

function mountRoot(el) {
  _rootEl = el
  // タグの幅を測る文字の書体を、スキンの書体で取り直す（描く前に測った分は捨てる）
  _measureCtx = null
  _textWidths.clear()
  // iframe の中のキー操作を受けるためにフォーカスを持つ
  el.focus({ preventScroll: true })
}
function focusRoot() {
  if (_rootEl) _rootEl.focus({ preventScroll: true })
}

function mountScroll(el) {
  _scrollEl = el
  if (_resizeObserver) _resizeObserver.disconnect()
  _resizeObserver = new ResizeObserver(function () {
    viewH.value = el.clientHeight
    listW.value = el.clientWidth
    scheduleLoad()
  })
  _resizeObserver.observe(el)
  // 検索・並びを変えると一覧の枠が作り直される。見えなくなったものに操作が効かないように、印を外す
  // （ライブラリの更新で読み直すだけのときは作り直されないので、印は残る）
  clearMarks()
  viewH.value = el.clientHeight
  listW.value = el.clientWidth
  // 一覧の枠は読み込み中の間は画面から外れて作り直される。覚えている位置へ戻す
  if (scrollTop.value > 0) el.scrollTop = scrollTop.value
  restoreViewState()
  scheduleLoad()
}

function onScroll() {
  if (_scrollRaf) return
  _scrollRaf = requestAnimationFrame(function () {
    _scrollRaf = 0
    if (!_scrollEl) return
    scrollTop.value = _scrollEl.scrollTop
    clearHover()
    scheduleLoad()
    scheduleSaveViewState()
  })
}

// 別の一覧になった（検索・並びを変えた）ら先頭へ
function onNewList() {
  selected.value = -1
  if (_restoring) return
  scrollTop.value = 0
  if (_scrollEl) _scrollEl.scrollTop = 0
}

// 見えている行の番号（上下の余分を含まない）
function visibleRange() {
  const h = rowH.value
  const first = Math.max(0, Math.floor(scrollTop.value / h))
  const last = Math.min(provTotal.value, Math.ceil((scrollTop.value + viewH.value) / h))
  return { first: first, last: last }
}

// 更新日・追加日・最後に見た日を、それぞれ見出しつきで並べる（どれか 1 つを選ぶ形はやめた。ユーザーと決めた）。
// 行では日付だけ、時刻まではモーダルで。見ていない動画の「最後に見た日」は「—」
function rowDates(item, details) {
  return [
    { key: 'mtime', label: tr('date.mtime'), title: tr('modal.mtime'), value: details ? formatDate(details.mtime) || '—' : '' },
    { key: 'imported', label: tr('date.imported'), title: tr('modal.imported'), value: details ? formatDate(details.importedAt) || '—' : '' },
    { key: 'viewed', label: tr('date.viewed'), title: tr('modal.lastViewed'), value: item.last_viewed_at ? formatDate(item.last_viewed_at) : '—' },
  ]
}
// フォルダのパス（フルパスからファイル名を除いた所）。ファイルを持たないものは空
function folderOf(fullPath) {
  if (!fullPath) return ''
  const i = Math.max(fullPath.lastIndexOf('\\'), fullPath.lastIndexOf('/'))
  return i > 0 ? fullPath.slice(0, i) : fullPath
}

// 行に出すタグは、欄の幅に入るだけ並べて、入らない分は「+N」にまとめる（乗せると残りの名前）。全部はモーダルで見る。
// 子のタグで自動で付いた親は、子があれば出さない（同じ枝を 2 つ並べない）。
// 幅は描く前に文字の幅から出す（描いてから測ると、行ごとに描き直しが要る）。値は 01-list.css の .fs-tag と同じ
const TAG_LINE_H = 20     // .fs-tag の高さ（既定の大きさのとき）
const TAG_FONT_PX = 11      // 詳細の文字の大きさが既定（12px）のとき。大きさを変えると同じ比で変わる
const TAG_PAD_X = 16      // 左右の余白の合計
const TAG_DOT = 11        // 色の点と、その右の隙間
const TAG_MAX_W = 140     // 1 つの最大の幅（長い名前は省略）。既定の大きさのとき
const tagFontPx = computed(function () { return TAG_FONT_PX * infoScale.value })
const tagMaxW = computed(function () { return Math.round(TAG_MAX_W * infoScale.value) })
const tagLineH = computed(function () { return Math.round(TAG_LINE_H * infoScale.value) })
const TAG_GAP = 5         // タグどうしの隙間
const FOOT_GAP = 10       // 評価の星とタグの間
// 評価の星の幅。描いたあとに測って直す（部品の大きさは本体が決めるので）
const ratingW = ref(94)
// タグに使える行の数（ほかに出しているものを除いた高さに入る数）。描いたあとに測って直す
const tagLines = ref(1)
// 文字の幅の見積もりと実際の幅のずれの分（見積もりが小さいと、ブラウザが先に折り返して最後の行が欠ける）
const TAG_SLACK = 2
let _measureCtx = null
let _measureFontPx = 0
const _textWidths = new Map()
function textWidth(text) {
  if (!_measureCtx) _measureCtx = document.createElement('canvas').getContext('2d')
  if (_measureFontPx !== tagFontPx.value) {
    // 文字の大きさが変わったら、覚えた幅は使えない
    const family = _rootEl ? getComputedStyle(_rootEl).fontFamily : 'Segoe UI, sans-serif'
    _measureFontPx = tagFontPx.value
    _measureCtx.font = _measureFontPx + 'px ' + family
    _textWidths.clear()
  }
  const cached = _textWidths.get(text)
  if (cached !== undefined) return cached
  const w = _measureCtx.measureText(text).width
  if (_textWidths.size > 5000) _textWidths.clear()
  _textWidths.set(text, w)
  return w
}
function tagChipWidth(tag) {
  return Math.min(tagMaxW.value, Math.ceil(TAG_PAD_X + TAG_DOT + textWidth(tag.name)))
}
function moreChipWidth(n) {
  return Math.ceil(TAG_PAD_X + textWidth(tr('moreTags', { count: n })))
}
function rowTags(details) {
  if (!details || !details.tags || details.tags.length === 0) return { shown: [], more: 0, hiddenNames: '' }
  const paths = details.tags.map(function (t) { return t.path })
  const leaves = details.tags.filter(function (t) {
    return !paths.some(function (p) { return p !== t.path && p.indexOf(t.path + '/') === 0 })
  })
  // タグは評価の星の右から並べ、入らなければ下の行へ折り返す。使える行の数は、ほかに出しているもの
  // （日付・パスなど）を除いた高さで決まる（tagLines）。最後の行には「+N」の分を空けておく
  const lines = tagLines.value
  const lineW = function (n) {
    return n === 0 && skinSettings.show_rating !== false ? infoW.value - ratingW.value - FOOT_GAP : infoW.value
  }
  const shown = []
  let line = 0
  let used = 0
  for (let i = 0; i < leaves.length && line < lines; i++) {
    const w = tagChipWidth(leaves[i]) + TAG_SLACK
    const rest = leaves.length - i - 1
    const reserve = rest > 0 ? TAG_GAP + moreChipWidth(rest) + TAG_SLACK : 0
    let start = used > 0 ? used + TAG_GAP : 0
    if (start + w > lineW(line)) {
      // この行に入らないので次の行へ
      line++
      used = 0
      start = 0
      if (line >= lines) break
    }
    // 最後の行では、後ろに残りがあれば「+N」も入るか見る
    if (line === lines - 1 && start + w + reserve > lineW(line)) break
    shown.push(leaves[i])
    used = start + w
  }
  const hidden = leaves.slice(shown.length)
  return { shown: shown, more: hidden.length, hiddenNames: hidden.map(function (t) { return t.path }).join('\n') }
}
// 描いたあとに評価の星の幅と、タグに使える行の数を測り、変わっていたら並べ直す
// （出すものの設定・行の高さを変えたときだけ変わる。スクロールでは変わらない）
function measureRating() {
  if (!_rootEl) return
  const el = _rootEl.querySelector('.fs-info__rating')
  if (el) {
    const w = Math.round(el.getBoundingClientRect().width)
    if (w > 0 && w !== ratingW.value) ratingW.value = w
  }
  measureTagLines()
}
const TAG_ROW_GAP = 5     // 折り返した行の間
function measureTagLines() {
  // 行の情報（パスなど）を読み終えた行で測る。読む前の行はパスが無く、空きを多く見積もるため
  const infos = _rootEl.querySelectorAll('.fs-info')
  let info = null
  for (let i = 0; i < infos.length; i++) {
    if (skinSettings.show_path === false || rowSize.value === 's' || infos[i].querySelector('.fs-info__path')) { info = infos[i]; break }
  }
  if (!info) return
  const gap = parseFloat(getComputedStyle(info).rowGap) || 0
  let fixed = 0
  let count = 0
  for (let i = 0; i < info.children.length; i++) {
    const c = info.children[i]
    if (c.classList.contains('fs-info__foot') || c.offsetParent === null) continue
    // 名前は L で 2 行まで出るので、短い名前の行で測っても 2 行分を取っておく
    if (c.classList.contains('fs-info__name') && rowSize.value === 'l') {
      fixed += (parseFloat(getComputedStyle(c).lineHeight) || c.offsetHeight) * 2
    } else {
      fixed += c.offsetHeight
    }
    count++
  }
  const free = frameH.value - fixed - gap * count
  const lines = Math.max(0, Math.floor((free + TAG_ROW_GAP) / (tagLineH.value + TAG_ROW_GAP)))
  if (lines !== tagLines.value) tagLines.value = lines
}
// 出すものを変えたら、描いたあとに測り直す
watch(function () {
  return [rowSize.value, skinSettings.show_dates, skinSettings.show_path, skinSettings.show_stats, skinSettings.show_resolution, skinSettings.show_view_count, skinSettings.show_rating, namePos.value, nameWrap.value, nameFont.value, infoFont.value]
}, function () {
  requestAnimationFrame(function () { requestAnimationFrame(measureRating) })
})

function buildRow(index) {
  const item = itemAt(index)
  const row = { index: index, top: index * rowH.value, item: item, id: item ? item.media_id : null }
  if (!item) return row
  const absent = absentKind(item)
  const info = previewCache.get(item.media_id)
  const details = detailsCache.get(item.media_id)
  row.absent = absent
  row.marked = isMarked(item.media_id)
  row.absentLabel = absent ? absentLabel(item) : ''
  // コマの情報をまだ読んでいない間は、作るボタンを出さない（読めたら帯かボタンのどちらかに決まる）
  row.infoLoaded = !!info
  // コマは間引かずに全部（枠に入らない分は横に送る）
  row.frames = info ? info.frames : []
  // 帯の先頭にサムネイルを置くか（設定。既定は置く）。コマのある動画だけ（コマの無い動画は、もともとサムネイルを出している）
  row.thumbHead = row.frames.length > 0 && skinSettings.show_thumb_in_strip !== false
  row.thumbSec = info ? info.startSec : null
  // サムネイルと同じ位置のコマは外す（設定。既定は外す）。自動のサムネイルはコンタクトシートの 1 枚目と同じ
  // 5% の位置から作るので、外さないと同じ絵が 2 枚並ぶ。位置を選び直したサムネイルが途中のコマと重なるときも外す
  if (row.thumbHead && typeof row.thumbSec === 'number' && skinSettings.hide_duplicate_frame !== false) {
    const sec = row.thumbSec
    const rest = row.frames.filter(function (f) { return Math.abs(f.timeSec - sec) > DUPLICATE_FRAME_SEC })
    // 全部が重なる（コマが 1 枚だけ）ときは外さない（帯がサムネイルだけになるのを避ける）
    if (rest.length > 0) row.frames = rest
  }
  row.overflow = framesOverflow(row.frames.length + (row.thumbHead ? 1 : 0))
  row.gen = genState.get(item.media_id) || null
  row.stats = [
    skinSettings.show_stats !== false ? formatDuration(item.duration_ms) : '',
    skinSettings.show_stats !== false && details ? formatBytes(details.fileSize) : '',
    skinSettings.show_resolution !== false ? resolutionLabel(item) : '',
    skinSettings.show_view_count !== false ? tr('stat.viewCount', { count: item.view_count > 0 ? item.view_count : 0 }) : '',
  ].filter(Boolean)
  row.dates = skinSettings.show_dates !== false ? rowDates(item, details) : []
  row.fullPath = details ? details.fullPath || '' : ''
  row.folder = skinSettings.show_path !== false ? folderOf(row.fullPath) : ''
  row.tags = skinSettings.show_tags !== false ? rowTags(details) : { shown: [], more: 0, hiddenNames: '' }
  return row
}

const rows = computed(function () {
  provTick.value
  const r = visibleRange()
  const start = Math.max(0, r.first - OVERSCAN)
  const end = Math.min(provTotal.value, r.last + OVERSCAN)
  const out = []
  for (let i = start; i < end; i++) out.push(buildRow(i))
  return out
})

// ── 選択と開く ─────────────────────────────────────────────────
const selected = ref(-1)

function selectRow(index) {
  if (index < 0 || index >= provTotal.value) return
  selected.value = index
  ensureVisible(index)
}

function ensureVisible(index) {
  if (!_scrollEl) return
  const top = index * rowH.value
  const bottom = top + rowH.value
  if (top < _scrollEl.scrollTop) _scrollEl.scrollTop = top
  else if (bottom > _scrollEl.scrollTop + viewH.value) _scrollEl.scrollTop = bottom - viewH.value
}

// 拡張子ごとに決めたアプリがあればそのアプリで、無ければ本体のビューアーで開く（デフォルト表示と同じ）。
// ビューアーで前後へ送れるように、読み込み済みの前後の ID も渡す
function openRow(index, startSec) {
  const item = itemAt(index)
  if (!item || absentKind(item)) return
  const items = []
  const from = Math.max(0, index - 200)
  const to = Math.min(provTotal.value, index + 200)
  for (let i = from; i < to; i++) {
    const it = itemAt(i)
    if (it) items.push({ media_id: it.media_id })
  }
  api.media.open(item.media_id, items, typeof startSec === 'number' ? startSec : undefined).catch(function (e) {
    console.error('[skin-filmstrip] 開けませんでした:', e)
  })
}

// 帯（コマ・サムネイル）のクリックは選ぶだけ。右側（名前と情報）のクリックは選んで詳細を開く
function onStripClick(row, ev) {
  focusRoot()
  if (markClick(row.index, ev)) return
  // 印を付けている間は、クリックだけで付け外しできる（デフォルト表示と同じ）
  if (markCount.value > 0) toggleMark(row.index)
  selectRow(row.index)
}
function onInfoClick(row, ev) {
  if (!row.item) return
  if (markClick(row.index, ev)) { focusRoot(); return }
  selectRow(row.index)
  openModal(row.index)
}
function onFrameDblClick(row, frame, ev) {
  if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return
  selectRow(row.index)
  openRow(row.index, frame.timeSec)
}
function onThumbDblClick(row, ev) {
  if (ev.ctrlKey || ev.metaKey || ev.shiftKey) return
  selectRow(row.index)
  // サムネイルの位置から開く（画像から選んだサムネイルは位置を持たないので、先頭から）
  openRow(row.index, typeof row.thumbSec === 'number' ? row.thumbSec : undefined)
}
// timeSec: 右クリックしたコマの位置。「プログラムから開く」がそこから開かせる（コマの外なら無し）
function onRowContextMenu(row, ev, timeSec) {
  if (!row.item) return
  // 印の付いていない行を右クリックしたら、その 1 件だけを対象にする（印は残す）
  const targets = targetsOf(row.item.media_id)
  selectRow(row.index)
  api.ui.showContextMenu({
    mediaId: row.item.media_id, x: ev.clientX, y: ev.clientY,
    timeSec: typeof timeSec === 'number' ? timeSec : undefined,
    mediaIds: targets,
  }).catch(function () {})
}
// 行の星で評価を変えた（一覧の項目も合わせる）
function onRowRating(row, rating) {
  if (row.item) row.item.rating = rating
  provTick.value++
}

function onKey(ev) {
  // 入力欄（検索欄・タグの入力）の中のキーは取らない
  const tag = ev.target && ev.target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || (ev.target && ev.target.isContentEditable)) {
    if (ev.key === 'Escape' && modal.open) { closeModal(); ev.preventDefault() }
    return
  }
  if (ev.ctrlKey || ev.metaKey || ev.altKey) return
  const page = Math.max(1, Math.floor(viewH.value / rowH.value) - 1)
  const cur = selected.value < 0 ? visibleRange().first - 1 : selected.value
  const move = function (to) {
    const index = Math.max(0, Math.min(provTotal.value - 1, to))
    // Shift を押しながら動かすと、起点からそこまでに印を付ける
    if (ev.shiftKey && !modal.open) {
      if (_markAnchor < 0 || markCount.value === 0) _markAnchor = selected.value >= 0 ? selected.value : index
      markRange(_markAnchor, index)
    }
    selectRow(index)
    if (modal.open) openModal(index)
    ev.preventDefault()
  }
  switch (ev.key) {
    case 'ArrowDown': move(cur + 1); break
    case 'ArrowUp': move(Math.max(0, cur - 1)); break
    case 'PageDown': if (!modal.open) move(cur + page); break
    case 'PageUp': if (!modal.open) move(cur - page); break
    case 'Home': if (!modal.open) move(0); break
    case 'End': if (!modal.open) move(provTotal.value - 1); break
    case 'Enter':
      if (selected.value >= 0) { openRow(selected.value); ev.preventDefault() }
      break
    case ' ':
      // 印を付け外しして次の行へ（続けて押すと順に付けていける）
      if (!modal.open && selected.value >= 0) {
        toggleMark(selected.value)
        if (selected.value < provTotal.value - 1) selectRow(selected.value + 1)
      }
      ev.preventDefault()
      break
    case 'i':
    case 'I':
      if (modal.open) closeModal()
      else if (selected.value >= 0) openModal(selected.value)
      ev.preventDefault()
      break
    case 'Escape':
      if (modal.open) { closeModal(); ev.preventDefault(); break }
      // 選んでいる行と、複数の選択をまとめて外す（既定の動きは止めない。ボタンに残ったフォーカスは本体が外す）
      selected.value = -1
      if (markCount.value > 0) clearMarks()
      break
  }
}

// ── 画面の状態をタブに預ける（起動し直したとき・保存したビューから開いたときに戻す） ──
let _saveTimer = null
let _restoring = false
let _restored = false

function scheduleSaveViewState() {
  if (!_restored) return
  clearTimeout(_saveTimer)
  _saveTimer = setTimeout(function () {
    api.tab.setViewState({ v: 1, top: visibleRange().first }).catch(function () {})
  }, 600)
}

function restoreViewState() {
  if (_restored || _restoring) return
  _restoring = true
  api.tab.getViewState().then(function (saved) {
    // 版が違う・形が違う値、もう無い位置は捨てる
    if (saved && saved.v === 1 && typeof saved.top === 'number' && saved.top > 0 && saved.top < provTotal.value && _scrollEl) {
      _scrollEl.scrollTop = saved.top * rowH.value
      scrollTop.value = _scrollEl.scrollTop
    }
  }).catch(function () {}).then(function () {
    _restoring = false
    _restored = true
    scheduleLoad()
  })
}
