import { Button, Glyph } from '@/ui';

export function SetupButton({ onClick }: { onClick: () => void }) {
  return (
    <Button size="sm" variant="secondary" onClick={onClick}>
      <Glyph name="settings" size={16} /> Setup
    </Button>
  );
}
