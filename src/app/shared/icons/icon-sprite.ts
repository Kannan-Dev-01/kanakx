import { ChangeDetectionStrategy, Component } from '@angular/core';

/**
 * Both icon sets, injected once at the app root:
 *  - `i-*`  duotone UI icons (nav, actions, states)
 *  - `ic-*` illustrated category icons (shaded, emoji-like)
 * Components reference them with <svg><use href="#i-home"/></svg>.
 */
@Component({
  selector: 'kx-icon-sprite',
  templateUrl: './icon-sprite.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IconSprite {}
