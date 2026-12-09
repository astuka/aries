import * as React from "react"

const MOBILE_BREAKPOINT = 768

/** Phone layout: narrow screens, plus phones held sideways (short touch screens), which are wider
 *  than the breakpoint but have no room for the icon rail. iPads (>= 768 wide, tall) keep the rail. */
export const PHONE_MEDIA = `(max-width: ${MOBILE_BREAKPOINT - 1}px), (pointer: coarse) and (max-height: 500px)`

export function useIsMobile() {
  const [isMobile, setIsMobile] = React.useState<boolean>(() =>
    typeof window !== "undefined" && window.matchMedia(PHONE_MEDIA).matches
  )

  React.useEffect(() => {
    const mql = window.matchMedia(PHONE_MEDIA)
    const onChange = () => setIsMobile(mql.matches)
    mql.addEventListener("change", onChange)
    onChange()
    return () => mql.removeEventListener("change", onChange)
  }, [])

  return isMobile
}
