// ── 表示用の小さな関数 ─────────────────────────────────────────
// t() は Skin 自身の翻訳（locales/*.json）。テンプレートではコアが同じ t を渡している

function tr(key, params) { return api.i18n.t('filmstrip.' + key, params) }
function localeTag() { return api.i18n.locale === 'en' ? 'en-US' : 'ja-JP' }

// サムネイルが作り直されたら URL を変えて読み直させる
const _thumbVersions = reactive(new Map())
api.events.onThumbGenerated(function (mediaId) {
  _thumbVersions.set(mediaId, (_thumbVersions.get(mediaId) ?? 0) + 1)
}).catch(function () {})
function thumbSrc(mediaId) {
  return 'http://thumb.localhost/media/' + mediaId + '?v=' + (_thumbVersions.get(mediaId) ?? 0)
}

function formatDuration(ms) {
  if (!ms || ms <= 0) return ''
  return formatClock(ms / 1000)
}
function formatClock(sec) {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  const pad = function (n) { return (n < 10 ? '0' : '') + n }
  return h > 0 ? h + ':' + pad(m) + ':' + pad(r) : m + ':' + pad(r)
}
function formatBytes(n) {
  if (typeof n !== 'number' || n <= 0) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let v = n
  let u = 0
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++ }
  return (u === 0 ? String(v) : v >= 100 ? v.toFixed(0) : v >= 10 ? v.toFixed(1) : v.toFixed(2)) + ' ' + units[u]
}
function formatDate(v) {
  if (!v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString(localeTag(), { year: 'numeric', month: '2-digit', day: '2-digit' })
}
function formatDateTime(v) {
  if (!v) return ''
  const d = new Date(v)
  if (isNaN(d.getTime())) return String(v)
  return d.toLocaleString(localeTag(), { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}
// 解像度は短い辺で「1080p」のように出す（縦向きの動画も同じ言い方になる）
function resolutionLabel(item) {
  if (!item || !item.width || !item.height) return ''
  return Math.min(item.width, item.height) + 'p'
}

// 不在の理由（デフォルト表示と同じ優先順）。不在の行はコマを読みに行かず、作るボタンも出さない
function absentKind(item) {
  if (!item) return null
  if (item.presence_status === 'unmounted') return 'unmounted'
  if (item.presence_status === 'absent') return 'file'
  if (item.presence_status === 'source_removed') return 'sourceRemoved'
  return null
}
function absentLabel(item) {
  const kind = absentKind(item)
  return kind ? tr('absent.' + kind) : ''
}

// ── <media-provider> とのつなぎ ─────────────────────────────────
// 一覧はタブの検索・並び・左パネルの絞り込みに従う <media-provider> から受け取る（manifest の mediaFilter で動画だけ）。
// スロットの値はテンプレートの外から見えないので、スロットの中の要素の vnode フックで受け取って覚える
const provItems = ref([])
const provTotal = ref(0)
// 一覧の中身が埋まった・書き換わったことを rows に伝える（配列の中身の差し替えを確実に拾うため）
const provTick = ref(0)
let _requestItemRange = null
let _loadAllIds = null
let _headId = null

function bindProvider(items, totalCount, requestItemRange, loadAllIds) {
  _requestItemRange = requestItemRange
  _loadAllIds = loadAllIds
  if (provItems.value !== items) {
    // 一覧が丸ごと入れ替わった（検索・並びの変更、ライブラリの更新）。先頭が変わっていれば別の一覧として先頭に戻し、
    // 同じなら位置を保つ（取り込みの知らせのたびに先頭へ飛ばないように）
    const head = items && items[0] ? items[0].media_id : null
    const isNewList = head !== _headId
    _headId = head
    provItems.value = items
    provTotal.value = totalCount
    if (isNewList) onNewList()
    provTick.value++
  }
  if (provTotal.value !== totalCount) {
    provTotal.value = totalCount
    provTick.value++
  }
  // 中身が埋まっただけなら provTick は上げない（items は Vue が見張っているので行は自分で描き直る）。
  // このフックはスキンの画面を描き直すたびに呼ばれるので、ここで上げると描き直しがもう 1 回走り、
  // コマに乗せる・帯を送るたびに 1 フレームが 70ms ほどになっていた
  scheduleLoad()
}

function itemAt(index) {
  const arr = provItems.value
  return arr && index >= 0 && index < arr.length ? arr[index] : null
}
