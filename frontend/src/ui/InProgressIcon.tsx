import { Contrast, type LucideIcon, type LucideProps } from 'lucide-react';
import { forwardRef } from 'react';
import { cx } from './cx';

export const InProgressIcon: LucideIcon = forwardRef<SVGSVGElement, LucideProps>(function InProgressIcon({ className, ...props }, ref) {
  return <Contrast ref={ref} className={cx('[&_path]:fill-current', className)} {...props} />;
});
