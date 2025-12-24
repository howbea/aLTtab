/* extension.js
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 2 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program.  If not, see <http://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-2.0-or-later
 */
 
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

import * as AppFavorites from 'resource:///org/gnome/shell/ui/appFavorites.js';
import * as ParentalControlsManager from 'resource:///org/gnome/shell/misc/parentalControlsManager.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import GObject from 'gi://GObject';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import Pango from 'gi://Pango';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import { Extension } from 'resource:///org/gnome/shell/extensions/extension.js';

let button;
let overlay;
let bottomBar;
let previewContainer;
let clones = [];
let selectedIndex = 0;
let keyHandlerId = null;

const MAX_W = 300; //280;
const MAX_H = 210; //195;

export default class PlainExampleExtension extends Extension {

    _createHotZone() {
    const monitor = Main.layoutManager.primaryMonitor;

    this._hotZone = new St.Widget({
        reactive: true,
        x: monitor.x,
        y: monitor.y + monitor.height - 1, // 最下端 1px
        width: monitor.width,
        height: 1,
        opacity: 0, // 完全透明
    });

    Main.layoutManager.uiGroup.add_child(this._hotZone);

    /*this._hotZone.connect('enter-event', () => {
        // すでに表示中なら何もしない
        if (this._overlay)
            return;

        if (this._hoverTimeoutId)
            return;

        this._hoverTimeoutId = GLib.timeout_add(
            GLib.PRIORITY_DEFAULT,
            400, // ← ドック風の遅延（300〜500）
            () => {
                this._hoverTimeoutId = 0;
                this._shownByMouse = true;
                this._showWidget();
                return GLib.SOURCE_REMOVE;
            }
        );
    });

    this._hotZone.connect('leave-event', () => {
        if (this._hoverTimeoutId) {
            GLib.source_remove(this._hoverTimeoutId);
            this._hoverTimeoutId = 0;
        }
    });*/
    this._hotZone.connect('enter-event', () => {
        if (this._overlay)
            return;
        this._showWidget();
    });

    this._hotZone.connect('leave-event', () => {
        //this._scheduleHideDock();
    });
}


    _showWidget() {
        if (this._overlay) return;
        if (Main.overview.visible) return;

        const monitor = Main.layoutManager.primaryMonitor;

        // === overlay ===
        this._overlay = new St.Widget({
            reactive: true,
            x: monitor.x,
            y: monitor.y,
            width: monitor.width,
            height: monitor.height,
        });

        this._overlay.connect('button-press-event', () => {
            this._closeWidget();
            return Clutter.EVENT_STOP;
        });

        // === bottomBar ===
        this._bottomBar = new St.BoxLayout({
            reactive: true,
            vertical: false,
            x: monitor.x,
            y: monitor.y + monitor.height - 320,
            width: monitor.width,
            height: 320,
            style: 'background-color: rgba(222, 221, 218, 1); padding: 12px;',
        });
        
        this._bottomBar.connect('enter-event', () => {
    // Dock 上に戻ってきたら hide をキャンセル
    if (this._hideTimeoutId) {
        GLib.source_remove(this._hideTimeoutId);
        this._hideTimeoutId = 0;
    }
});

this._bottomBar.connect('leave-event', () => {
    // ★ マウスで出したときだけ有効
    //if (!this._shownByMouse)
      //  return;
    if (this._altTabMode)
        return;

    if (this._hideTimeoutId)
        return;

    this._hideTimeoutId = GLib.timeout_add(
        GLib.PRIORITY_DEFAULT,
        400,
        () => {
            this._hideTimeoutId = 0;
            this._closeWidget();
            return GLib.SOURCE_REMOVE;
        }
    );
});


        // make focusable
        this._bottomBar.reactive = true;
        this._bottomBar.can_focus = true;
        this._bottomBar.focus_on_click = true;
        
        this._bottomBar.connect('key-press-event', (_, e) => {
    const k = e.get_key_symbol();
    if (k === Clutter.KEY_Escape || k === Clutter.KEY_Return || k === Clutter.KEY_KP_Enter) {
        this._closeWidget();
        return Clutter.EVENT_STOP;
    }
    return Clutter.EVENT_STOP;
});


        // === previewContainer ===
        this._previewContainer = new St.BoxLayout({
            reactive: true,
            vertical: false,
            style: 'spacing: 12px;',
            x_expand: true,
            x_align: Clutter.ActorAlign.CENTER,
        });

        this._previewWrapper = new St.Bin({
            child: this._previewContainer,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
            y_expand: false,
        });

        this._bottomBar.add_child(this._previewWrapper);

        // add overlay / bottomBar into uiGroup
        Main.layoutManager.uiGroup.add_child(this._overlay);
        this._overlay.add_child(this._bottomBar);

        // populate previews
        this._populateClones();

        // reorder by active window
        //this._reorderByActiveWindow();

        // set initial highlight
        //this._selectedIndex = 0;
        this._focusActiveWindow();
        this._updateHighlight();

        // connect modal-like captured-event to seize keys & clicks
        this._modalHandlerId = global.stage.connect(
            'captured-event',
            this._onCapturedEvent.bind(this)
        );

        // ensure apps lose focus and bottomBar gets focus
        try { global.display.set_key_focus(null); } catch (e) {}
        // wait a tick for mapping, then grab
        GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            try { this._bottomBar.grab_key_focus(); } catch (e) {}
            // also ensure the currently selected box gets focus if possible
            try {
                const sel = this._clones[this._selectedIndex];
                if (sel && sel.box)
                    sel.box.grab_key_focus();
            } catch (e) {}
            return GLib.SOURCE_REMOVE;
        });

        // animate in
        const finalY = monitor.y + monitor.height - 320; // 最終位置
        const startY = finalY + 320; // 少し下

        this._bottomBar.set_position(monitor.x, startY);
        this._bottomBar.opacity = 0;

        this._bottomBar.ease({
            y: finalY,
            opacity: 255,
            duration: 250,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });

        this._overlay.opacity = 0;
        this._overlay.ease({
            opacity: 255,
            duration: 250,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD,
        });
        
        this._overviewSignalId = Main.overview.connect('showing',
            () => {
                this._closeWidget();
            }
        );
    }

    _populateClones() {
    // 前回のクローンをクリア
    this._clones = [];
    this._previewContainer.remove_all_children();

    const tracker = Shell.WindowTracker.get_default();
    const wins = global.get_window_actors()
        .map(a => a.meta_window)
        .filter(w => w && tracker.get_window_app(w));

    for (let i = 0; i < wins.length; i++) {
        const win = wins[i];
        const actor = win.get_compositor_private();
        if (!actor) continue;

        const app = tracker.get_window_app(win);
        const icon = app ? app.create_icon_texture(52) : new St.Icon({
            icon_name: 'application-x-executable-symbolic',
            icon_size: 52,
        });
        icon.set({
            x_expand: false,
            y_expand: false,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        // クローンプレビュー
        const w = actor.width || 1;
        const h = actor.height || 1;
        const aspect = w / h;

        let pw = MAX_W;
        let ph = pw / aspect;
        if (ph > MAX_H) {
            ph = MAX_H;
            pw = ph * aspect;
        }

        const clone = new Clutter.Clone({
            source: actor,
            width: pw,
            height: ph,
            reactive: true,
        });

        // タイトル
        const titleText = win.get_title() || (app && app.get_name()) || '—';
        /*const title = new St.Label({
            text: titleText,
            style: 'color:white; font-size:14px;',
            x_expand: true,
            y_expand: false,
            x_align: Clutter.ActorAlign.START,
        });
        title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);*/

        // 上段: アイコン＋タイトル横並び
        // 上段: アイコン＋タイトル横並び
const topBox = new St.BoxLayout({
    vertical: false,          // 横並び
    style: 'spacing:6px;',
    x_align: Clutter.ActorAlign.FILL,  // 左右いっぱいに広げる
    y_align: Clutter.ActorAlign.CENTER,
});

// アイコンを左寄せ
icon.set({
    x_expand: false,
    y_expand: false,
    x_align: Clutter.ActorAlign.START,
    y_align: Clutter.ActorAlign.CENTER,
});

topBox.add_child(icon);

// タイトルはアイコンの右で残りスペースを使用
const title = new St.Label({
    text: titleText,
    style: 'color:black; font-size:14px;',
    x_expand: true,              // 右に広がる
    y_expand: false,
    x_align: Clutter.ActorAlign.START,
    y_align: Clutter.ActorAlign.END,
});
title.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);

topBox.add_child(title);


        // 下段: プレビュー
        const cloneContainer = new St.Bin({
            child: clone,
            width: MAX_W,
            height: MAX_H,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });

        // 外側縦ボックスに上段＋下段を追加
        const itemBox = new St.BoxLayout({
            vertical: true,
            reactive: true,
            style: 'spacing:6px; padding:6px; border-radius:10px;',
            width: 320,
            x_align: Clutter.ActorAlign.CENTER,
            y_align: Clutter.ActorAlign.CENTER,
        });
        itemBox.add_child(topBox);
        itemBox.add_child(cloneContainer);

        // ホバーで背景変化
        itemBox.connect('enter-event', () => {
            itemBox.set_style('spacing:6px; padding:6px; border-radius:10px; background-color: rgba(255,255,255,0.35);');
        });
        itemBox.connect('leave-event', () => {
            itemBox.set_style('spacing:6px; padding:6px; border-radius:10px;');
        });

        // クリックでウィンドウをアクティブ化
        itemBox.connect('button-press-event', () => {
            try { win.activate(global.get_current_time()); } catch (e) {}
            this._closeWidget();
            return Clutter.EVENT_STOP;
        });

        // プレビューコンテナに追加
        this._previewContainer.add_child(itemBox);
        this._clones.push({ win, box: itemBox });
    }
}

    _focusActiveWindow() {
    const activeWin = global.display.get_focus_window();
    if (!activeWin)
        return;

    const idx = this._clones.findIndex(c => c.win === activeWin);
    if (idx >= 0)
        this._selectedIndex = idx;
}


    _reorderByActiveWindow() {
        try {
            const activeWin = global.display.get_focus_window();
            const idx = this._clones.findIndex(c => c.win === activeWin);
            if (idx > 0) {
                const [activeItem] = this._clones.splice(idx, 1);
                this._clones.unshift(activeItem);

                // refresh container ordering
                this._previewContainer.remove_all_children();
                this._clones.forEach(c => this._previewContainer.add_child(c.box));
            }
        } catch (e) {}
    }

    _onCapturedEvent(actor, event) {
        const type = event.type();
        
        if (type === Clutter.EventType.BUTTON_PRESS) {
        // ★ bottomBar内のクリックなら閉じない
        if (this._bottomBar && this._bottomBar.contains(event.get_source())) {
            event.stop();
            return Clutter.EVENT_STOP;
        }

        // ★ bottomBar外（背景）クリックは閉じる
        this._closeWidget();
        event.stop();
        return Clutter.EVENT_STOP;
    }

        // BUTTON_PRESS -> outside click closes
        /*if (type === Clutter.EventType.BUTTON_PRESS) {
            this._closeWidget();
            event.stop();
            return Clutter.EVENT_STOP;
        }*/

        if (type === Clutter.EventType.KEY_PRESS) {
            const symbol = event.get_key_symbol();

            switch (symbol) {
                case Clutter.KEY_Escape:
                    this._closeWidget();
                    event.stop();
                    return Clutter.EVENT_STOP;

                case Clutter.KEY_Left:
                    this._selectPrev();
                    event.stop();
                    return Clutter.EVENT_STOP;

                case Clutter.KEY_Right:
                case Clutter.KEY_Tab:
                    this._selectNext();
                    event.stop();
                    return Clutter.EVENT_STOP;

                case Clutter.KEY_Return:
                case Clutter.KEY_KP_Enter:
                    this._activateCurrent();
                    event.stop();
                    return Clutter.EVENT_STOP;
            }

            // keep focus on our bottomBar like pushModal
            try { global.display.set_key_focus(null); } catch (e) {}
            try { this._bottomBar.grab_key_focus(); } catch (e) {}

            event.stop();
            return Clutter.EVENT_STOP;
        }

        return Clutter.EVENT_PROPAGATE;
    }
    
    /*startAltTab(backward) {
    if (Main.overview.visible)
        return;

    this._altTabMode = true;

    this._showWidget();   // ← 既存ドックをそのまま使う

    if (backward)
        this._selectPrev();
    else
        this._selectNext();
}*/
startAltTab(backward) {
    this._showWidget();

    // 何もしない
    // 初期選択は _focusActiveWindow() に任せる
}


_startKeyMode(backward) {
    this._keyMode = true;

    this._showWidget();

    if (backward)
        this._selectPrev();
    else
        this._selectNext();

    // bottomBar にだけキーを渡す
    global.stage.set_key_focus(this._bottomBar);
}



    _selectNext() {
        if (!this._clones.length) return;
        this._selectedIndex = (this._selectedIndex + 1) % this._clones.length;
        this._updateHighlight();
        // ensure visual focus
        try { this._clones[this._selectedIndex].box.grab_key_focus(); } catch (e) {}
    }

    _selectPrev() {
        if (!this._clones.length) return;
        this._selectedIndex = (this._selectedIndex - 1 + this._clones.length) % this._clones.length;
        this._updateHighlight();
        try { this._clones[this._selectedIndex].box.grab_key_focus(); } catch (e) {}
    }

    _updateHighlight() {
        this._clones.forEach((c, i) => {
            if (i === this._selectedIndex)
                c.box.set_style('spacing:6px; padding:6px; border-radius:10px; background-color: rgba(255,255,255,0.32);');
            else
                c.box.set_style('spacing:6px; padding:6px; border-radius:10px;');
        });
    }

    _activateCurrent() {
        const info = this._clones[this._selectedIndex];
        if (!info) return;
        try { info.win.activate(global.get_current_time()); } catch (e) {}
        this._closeWidget();
    }

    _closeWidget() {
    
        this._altTabMode = false;
        // animate out
        if (!this._bottomBar || !this._overlay) {
            // ensure handlers removed
            if (this._modalHandlerId) {
                try { global.stage.disconnect(this._modalHandlerId); } catch (e) {}
                this._modalHandlerId = 0;
            }
            return;
        }

        const endY = this._bottomBar.y + 320; //- 10; //- 15;
        this._bottomBar.ease({
            y: endY,
            //y: monitor.y + monitor.height,
            opacity: 0,
            duration: 200,
            mode: Clutter.AnimationMode.EASE_IN_QUAD,
            onComplete: () => {
                // clear clones
                this._clones = [];

                // remove preview wrapper safely
                if (this._previewWrapper && this._bottomBar) {
                    if (this._bottomBar.contains(this._previewWrapper))
                        this._bottomBar.remove_child(this._previewWrapper);
                }
                if (this._previewContainer) {
                    try { this._previewContainer.destroy(); } catch (e) {}
                    this._previewContainer = null;
                }
                if (this._previewWrapper) {
                    try { this._previewWrapper.destroy(); } catch (e) {}
                    this._previewWrapper = null;
                }

                // remove bottomBar
                if (this._bottomBar) {
                    try {
                        if (this._overlay && this._overlay.contains(this._bottomBar))
                            this._overlay.remove_child(this._bottomBar);
                        this._bottomBar.destroy();
                    } catch (e) {}
                    this._bottomBar = null;
                }

                // remove overlay
                if (this._overlay) {
                    try {
                        if (Main.layoutManager.uiGroup.contains(this._overlay))
                            Main.layoutManager.uiGroup.remove_child(this._overlay);
                        this._overlay.destroy();
                    } catch (e) {}
                    this._overlay = null;
                }

                // disconnect modal handler
                if (this._modalHandlerId) {
                    try { global.stage.disconnect(this._modalHandlerId); } catch (e) {}
                    this._modalHandlerId = 0;
                }
            },
        });

        // fade overlay
        try {
            this._overlay.ease({ opacity: 0, duration: 200, mode: Clutter.AnimationMode.EASE_IN_QUAD });
        } catch (e) {}
        
        if (this._overviewSignalId) {
            Main.overview.disconnect(this._overviewSignalId);
            this._overviewSignalId = 0;
        }
        
        this._shownByMouse = false;

        if (this._hideTimeoutId) {
            GLib.source_remove(this._hideTimeoutId);
            this._hideTimeoutId = 0;
        }
    }

    enable() {
        this._overlay = null;
        this._bottomBar = null;
        this._previewWrapper = null;
        this._previewContainer = null;
        this._clones = [];
        this._selectedIndex = 0;
        this._modalHandlerId = 0;        
        this._hotZone = null;
        this._shownByMouse = false;
        this._hoverTimeoutId = 0;
        this._createHotZone();
        this._altTabMode = false;
        
        this.switchWorkspaceId = global.window_manager.connect('switch-workspace', () => {
                let windows = global.display.get_tab_list(Meta.TabList.NORMAL_ALL, global.workspace_manager.get_active_workspace());
                windows = global.display.sort_windows_by_stacking(windows);
                if (windows.length) {
                    let topWindow = windows[windows.length - 1];
                    topWindow.focus(Clutter.CURRENT_TIME);
                }
        });
        
        this._altTabHandler = () => {
        this._startKeyMode(false);
        //this.startAltTab(false);
        };
        
        this._altTabBackwardHandler = () => {
        this._startKeyMode(true);
        //this.startAltTab(true);
        };
        
        Main.wm.setCustomKeybindingHandler(
            'switch-applications',
            Shell.ActionMode.ALL,
            this._altTabHandler
        );

        Main.wm.setCustomKeybindingHandler(
            'switch-applications-backward',
            Shell.ActionMode.ALL,
            this._altTabBackwardHandler
        );
    }

    disable() {
    }
}
