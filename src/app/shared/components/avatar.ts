import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { initials } from '../ui';

@Component({
  selector: 'kx-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<span class="av" [class.sm]="small()" [style.background]="color()">{{ label() }}</span>`,
  styles: [`
    .av { width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center;
          font-weight: 800; font-size: 15px; color: #fff; flex: none; letter-spacing: .02em; }
    .av.sm { width: 30px; height: 30px; font-size: 12px; }
  `],
})
export class Avatar {
  readonly name = input.required<string>();
  readonly color = input<string>('#6b7a99');
  readonly small = input<boolean>(false);
  protected label = () => initials(this.name());
}
