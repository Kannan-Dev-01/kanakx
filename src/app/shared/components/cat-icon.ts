import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { isIllustrated, illustratedId } from '../ui';

/** Renders a category icon: an illustrated symbol, or a literal emoji. */
@Component({
  selector: 'kx-cat-icon',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (illustrated()) {
      <svg class="ill"><use [attr.href]="'#ic-' + symbolId()"></use></svg>
    } @else {
      <span class="em">{{ icon() }}</span>
    }
  `,
  styles: [':host{display:inline-flex;align-items:center;justify-content:center}'],
})
export class CatIcon {
  readonly icon = input.required<string>();
  protected illustrated = () => isIllustrated(this.icon());
  protected symbolId = () => illustratedId(this.icon());
}
