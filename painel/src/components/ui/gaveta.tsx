"use client"

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"

// Gaveta lateral (celular): um diálogo preso à esquerda, com fundo escurecido e foco preso dentro.
function Gaveta(props: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="gaveta" {...props} />
}

function GavetaConteudo({ className, children, ...props }: DialogPrimitive.Popup.Props) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
      <DialogPrimitive.Popup
        className={cn(
          "fixed inset-y-0 left-0 z-50 flex w-[min(20rem,85vw)] flex-col bg-background pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] shadow-xl outline-none duration-200 data-open:animate-in data-open:slide-in-from-left data-closed:animate-out data-closed:slide-out-to-left motion-reduce:animate-none",
          className,
        )}
        {...props}
      >
        {children}
      </DialogPrimitive.Popup>
    </DialogPrimitive.Portal>
  )
}

const GavetaTitulo = DialogPrimitive.Title
const GavetaFechar = DialogPrimitive.Close

export { Gaveta, GavetaConteudo, GavetaTitulo, GavetaFechar }
