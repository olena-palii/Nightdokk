import { useEffect, type RefObject } from 'react';

export function useOutsidePress(
  isOpen: boolean,
  inside: readonly RefObject<HTMLElement | null>[],
  onPress: (target: EventTarget | null) => void,
) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const onDown = ({ target }: PointerEvent) => {
      if (target instanceof Node && inside.some((ref) => ref.current?.contains(target))) return;
      onPress(target);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [isOpen, inside, onPress]);
}
