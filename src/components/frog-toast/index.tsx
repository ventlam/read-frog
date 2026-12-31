import { kebabCase } from "case-anything"
import * as React from "react"
import { Toaster } from "sonner"

import { browser } from "#imports"
import skimIcon from "@/assets/icons/skim-ai.png?url&no-inline"
import { APP_NAME } from "@/utils/constants/app"

const skimIconUrl = new URL(skimIcon, browser.runtime.getURL("/")).href

const skimIconElement = (
  <img
    src={skimIconUrl}
    alt="🐸"
    style={{
      maxWidth: "100%",
      height: "auto",
      minHeight: "20px",
      minWidth: "20px",
    }}
  />
)

function FrogToast({ position = "bottom-left", toastOptions, ...props }: React.ComponentProps<typeof Toaster>) {
  return (
    <Toaster
      {...props}
      position={position}
      richColors
      icons={{
        warning: skimIconElement,
        success: skimIconElement,
        error: skimIconElement,
        info: skimIconElement,
        loading: skimIconElement,
      }}
      toastOptions={{
        ...toastOptions,
        className: [`${kebabCase(APP_NAME)}-toaster`, toastOptions?.className].filter(Boolean).join(" "),
      }}
      className="z-[2147483647] notranslate"
    />
  )
}

export default FrogToast
