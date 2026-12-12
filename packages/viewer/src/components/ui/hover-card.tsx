import { PreviewCard as PreviewCardPrimitive } from "@base-ui/react/preview-card"
import { cn } from "@/lib/utils"

// shadcn/ui (base-nova) の HoverCard。Base UI の PreviewCard を使う。
function HoverCard<Payload>({ ...props }: PreviewCardPrimitive.Root.Props<Payload>) {
  return <PreviewCardPrimitive.Root data-slot="hover-card" {...props} />
}

/** 離れた所にある引き金(HoverCardTrigger の handle)から、1つの HoverCard を開くための持ち手 */
const createHoverCardHandle = PreviewCardPrimitive.createHandle

function HoverCardTrigger<Payload>({ delay = 400, closeDelay = 120, ...props }: PreviewCardPrimitive.Trigger.Props<Payload>) {
  return <PreviewCardPrimitive.Trigger data-slot="hover-card-trigger" delay={delay} closeDelay={closeDelay} {...props} />
}

function HoverCardContent({
  className,
  positionerClassName,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  collisionBoundary,
  collisionAvoidance,
  ...props
}: PreviewCardPrimitive.Popup.Props &
  Pick<PreviewCardPrimitive.Positioner.Props, "align" | "side" | "sideOffset" | "collisionBoundary" | "collisionAvoidance"> & { positionerClassName?: string }) {
  return (
    <PreviewCardPrimitive.Portal>
      <PreviewCardPrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        collisionBoundary={collisionBoundary}
        collisionAvoidance={collisionAvoidance}
        className={cn("isolate z-40", positionerClassName)}
      >
        <PreviewCardPrimitive.Popup
          data-slot="hover-card-content"
          className={cn(
            "w-80 max-w-[calc(100vw-24px)] origin-(--transform-origin) rounded-xl border border-line bg-popover p-3.5 text-popover-foreground outline-hidden",
            "transition-[opacity,scale] duration-120 data-ending-style:scale-97 data-ending-style:opacity-0 data-starting-style:scale-97 data-starting-style:opacity-0",
            className,
          )}
          {...props}
        />
      </PreviewCardPrimitive.Positioner>
    </PreviewCardPrimitive.Portal>
  )
}

/**
 * カードと引き金をつなぐ矢印。回した四角を、カードと同じ地と同じ細い枠で描き、引き金の側の2辺だけに枠を付ける
 * (カードの側の半分はカードの地に重なって枠の線を消すので、矢印とカードが1つの面に見える)。影は付けない
 */
function HoverCardArrow({ className, ...props }: PreviewCardPrimitive.Arrow.Props) {
  return (
    <PreviewCardPrimitive.Arrow
      data-slot="hover-card-arrow"
      className={cn(
        "size-3 rotate-45 border-line bg-popover",
        "data-[side=bottom]:-top-1.5 data-[side=bottom]:border-t data-[side=bottom]:border-l",
        "data-[side=top]:-bottom-1.5 data-[side=top]:border-r data-[side=top]:border-b",
        "data-[side=left]:-right-1.5 data-[side=left]:border-t data-[side=left]:border-r",
        "data-[side=right]:-left-1.5 data-[side=right]:border-b data-[side=right]:border-l",
        className,
      )}
      {...props}
    />
  )
}

export { HoverCard, HoverCardArrow, HoverCardContent, HoverCardTrigger, createHoverCardHandle }
