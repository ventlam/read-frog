import { browser } from "#imports"

export async function openOptionsPage(page?: "welcome") {
  await browser.tabs.create({
    active: true,
    url: browser.runtime.getURL("/options.html") + (page ? `#/${page}` : ""),
  })
}
