// この関数だけを文字列化し、デモの sandbox 内で動かす。親に HTML や CSS を渡さない。
export async function snapshot(port: MessagePort) {
  try {
    const w = document.documentElement.clientWidth
    const h = Math.ceil(document.body.getBoundingClientRect().height)
    if (!w || !h || w * h > 8_000_000 || h > 8192) throw Error()
    const copy = document.documentElement.cloneNode(true) as HTMLElement
    // DOM の属性には初期値しか残らない。フォームは現在値を写し、秘密の入力は除く。
    const controls = copy.querySelectorAll("input,textarea,option,canvas")
    document.querySelectorAll("input,textarea,option,canvas").forEach((el, i) => {
      const out = controls[i]
      if (el instanceof HTMLInputElement) {
        out.toggleAttribute("checked", el.checked)
        out.setAttribute("value", ["password", "file", "hidden"].includes(el.type) ? "" : el.value)
      } else if (el instanceof HTMLTextAreaElement) out.textContent = el.value
      else if (el instanceof HTMLOptionElement) out.toggleAttribute("selected", el.selected)
      else if (el instanceof HTMLCanvasElement) {
        const img = document.createElement("img")
        img.src = el.toDataURL()
        img.width = el.clientWidth
        img.height = el.clientHeight
        out.replaceWith(img)
      }
    })
    copy.querySelectorAll("script,meta,iframe").forEach((el) => el.remove())
    copy.style.colorScheme = getComputedStyle(document.documentElement).colorScheme
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(copy)}</foreignObject></svg>`
    const image = new Image()
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg)
    await image.decode()
    const canvas = document.createElement("canvas")
    const scale = w * h <= 2_000_000 ? 2 : 1
    canvas.width = w * scale
    canvas.height = h * scale
    canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height)
    port.postMessage(canvas.toDataURL())
  } catch {
    port.postMessage(null)
  } finally {
    port.close()
  }
}
