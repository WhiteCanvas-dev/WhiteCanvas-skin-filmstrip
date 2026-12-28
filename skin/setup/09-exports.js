// ── テンプレートへ渡すもの ──────────────────────────────────────
// ここに無い関数をテンプレートから呼ぶと、その行を描いた時点で画面が消える（エラーは iframe の中にしか出ない）
return {
  // 表示用
  thumbSrc, formatClock, formatDuration, absentLabel,
  // <media-provider> とのつなぎ・一覧
  bindProvider, mountRoot, mountScroll, onScroll, provTotal,
  rows, totalH, rowH, rowSize, frameH, frameW, infoW, stripW, selected, tagLines,
  namePos, nameWrap, infoHidden, rootStyle,
  // 操作
  onKey, onStripClick, onInfoClick, onFrameDblClick, onThumbDblClick, onRowContextMenu, onRowRating,
  // コマの生成と、乗せたときの再生
  onGenerateClick, onGenerateVisible, missingVisible, notice,
  onFrameEnter, onFrameLeave, isHovering,
  // 帯を横に送る
  onStripScroll, canSlide, slideStrip, onTrackPointerDown, onTrackWheel,
  // 複数の選択（印）
  markCount, onMarksClear, onMarkAll,
  // ほかのアプリへのドラッグ
  onFilePointerDown,
  // 詳細のモーダル
  modal, closeModal, modalStep, modalSections, modalGenState,
  onModalFrameClick, onModalFrameDblClick, onModalPlay, onModalRowAction, onModalRating, onModalGenerate,
}
