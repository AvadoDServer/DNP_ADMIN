import React, { forwardRef } from "react";
import { cn } from "./cn";
import Spinner from "./Spinner";

/**
 * Button — token-driven, accessible.
 *
 * variant: primary | secondary | outline | ghost | danger | success
 * size:    sm | md | lg (md is the 44px touch target default)
 * loading: shows a spinner and disables interaction
 * pill:    force the fully-rounded "Appliance" pill shape on any variant
 *          (primary/secondary already default to it — see PILL_VARIANTS)
 */
const VARIANTS = {
  primary:
    "bg-accent text-accent-fg shadow-sm hover:bg-accent-hover hover:text-accent-fg active:bg-accent-active focus-visible:shadow-focus",
  secondary:
    "bg-surface text-fg border border-border-strong hover:bg-surface-hover hover:text-fg hover:border-fg-subtle focus-visible:shadow-focus",
  outline:
    "bg-transparent text-accent border border-accent/60 hover:bg-accent/10 hover:text-accent hover:border-accent focus-visible:shadow-focus",
  ghost:
    "bg-transparent text-fg-muted hover:bg-fg/[0.06] hover:text-fg focus-visible:shadow-focus",
  danger:
    "bg-danger-solid text-danger-fg shadow-sm hover:brightness-110 hover:text-danger-fg active:brightness-95 focus-visible:shadow-focus",
  success:
    "bg-success-solid text-success-fg shadow-sm hover:brightness-110 hover:text-success-fg active:brightness-95 focus-visible:shadow-focus",
};

// Appliance visual system: primary and secondary buttons are pills; every
// other variant keeps the control radius unless the caller opts in with
// the `pill` prop (used e.g. by the confirm dialogs to match a pill Cancel).
const PILL_VARIANTS = new Set(["primary", "secondary"]);

const SIZES = {
  // 40px tall on phones (a finger-sized target), 32px from sm up.
  sm: "h-10 px-3.5 text-[0.8125rem] gap-1.5 sm:h-8",
  md: "h-11 px-5 text-sm gap-2",
  lg: "h-12 px-6 text-base gap-2.5",
};

const Button = forwardRef(function Button(
  {
    as: Tag = "button",
    variant = "primary",
    size = "md",
    pill = false,
    loading = false,
    disabled = false,
    leftIcon,
    rightIcon,
    className,
    children,
    type = "button",
    onClick,
    ...props
  },
  ref
) {
  const isDisabled = disabled || loading;
  const isRealButton = Tag === "button";
  const isPill = pill || PILL_VARIANTS.has(variant);

  // A native `disabled` attribute is a no-op on a non-button element (e.g.
  // `as={Link}` renders an <a>, which stays focusable and clickable even
  // when `disabled` is set). For those, fall back to the ARIA-disabled
  // pattern: remove it from the tab order, mark it for assistive tech, and
  // swallow clicks instead of relying on the DOM attribute. Real buttons
  // keep the native `disabled` behaviour unchanged.
  const extraDisabledProps = !isRealButton && isDisabled ? { "aria-disabled": "true", tabIndex: -1 } : {};

  const handleClick = e => {
    if (!isRealButton && isDisabled) {
      e.preventDefault();
      return;
    }
    if (onClick) onClick(e);
  };

  return (
    <Tag
      ref={ref}
      {...(isRealButton ? { type, disabled: isDisabled } : {})}
      {...extraDisabledProps}
      aria-busy={loading || undefined}
      onClick={handleClick}
      className={cn(
        "relative inline-flex select-none items-center justify-center whitespace-nowrap font-semibold transition-all duration-150 focus:outline-none",
        isPill ? "rounded-full" : "rounded-control",
        SIZES[size] || SIZES.md,
        VARIANTS[variant] || VARIANTS.primary,
        isDisabled && "pointer-events-none opacity-55",
        "active:translate-y-px",
        className
      )}
      {...props}
    >
      {loading && <Spinner size={size === "lg" ? "md" : "sm"} aria-hidden />}
      {!loading && leftIcon}
      {children != null && <span className={loading ? "opacity-90" : undefined}>{children}</span>}
      {!loading && rightIcon}
    </Tag>
  );
});

export default Button;
