import { describe, it, expect, beforeEach } from 'vitest';
import { loadApp } from './load-app.js';

let win, doc, sent;
const HERE = { lat: 25.0478, lng: 121.517 };
beforeEach(async () => {
    ({ window: win, document: doc } = await loadApp());
    win.eval(`state.shops = [
        { id: 'far', name: '遠', lat: 25.1, lng: 121.6 }, { id: 'none', name: '沒座標' },
        { id: 'near', name: '近', lat: 25.048, lng: 121.518, google_place_id: 'g-near' }]; state.shopsLoaded = true; placesEnabled = true`);
    sent = [];
    win.apiFetch = async (path, opts) => {
        sent.push(opts.body);
        return { places: [
            { id: 'g-near', displayName: '近', location: HERE },
            { id: 'g-new', displayName: '新店', formattedAddress: '某路', location: { lat: 25.05, lng: 121.517 } },
        ] };
    };
});

it('距離與顯示', () => {
    expect(win.distanceMeters(HERE, HERE)).toBe(0);
    expect(win.distanceMeters({ lat: 25, lng: 121 }, { lat: 26, lng: 121 })).toBeCloseTo(111_195, -2);
    expect([3, 347, 1234, 15_600].map(win.formatDistance)).toEqual(['10 公尺', '350 公尺', '1.2 公里', '16 公里']);
});

describe('找附近的店', () => {
    const names = sel => [...doc.querySelectorAll(sel)].map(el => el.textContent.trim());
    const geo = impl => Object.defineProperty(win.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: impl } });
    const press = async () => {
        win.openShopPicker({ allowEmpty: false });
        doc.querySelector('.shop-picker-near').click();
        await new Promise(r => setTimeout(r, 20));
    };

    it('清單由近到遠、沒座標的最後；下面只列還沒在清單裡的店', async () => {
        geo(ok => ok({ coords: { latitude: HERE.lat, longitude: HERE.lng } }));
        await press();
        expect([...doc.querySelectorAll('.shop-picker-list-item')].map(b => b.dataset.shopId)).toEqual(['near', 'far', 'none']);
        expect(doc.querySelector('.shop-picker-google-title').textContent).toContain('還沒在清單裡');
        expect(names('.bf-option-addr')).toEqual(['某路']);
    });

    it('送給伺服器的座標只到小數第 3 位；沒按之前不要位置、不帶座標', async () => {
        let asked = 0;
        geo(ok => { asked += 1; ok({ coords: { latitude: 25.04781234, longitude: 121.51709876 } }); });
        win.openShopPicker({});
        expect(asked).toBe(0);
        doc.querySelector('.modal-close').click();
        await press();
        expect(sent).toEqual([{ query: '咖啡店', near: { lat: 25.048, lng: 121.517 } }]);
    });

    it('打字搜尋不送位置；清空搜尋字就回到附近的結果', async () => {
        geo(ok => ok({ coords: { latitude: HERE.lat, longitude: HERE.lng } }));
        await press();
        const box = doc.querySelector('.shop-picker-search');
        const type = v => { box.value = v; box.dispatchEvent(new win.Event('input')); };
        type('zzz');
        await new Promise(r => setTimeout(r, 450));
        expect(sent.at(-1)).toEqual({ query: 'zzz' });
        expect(doc.querySelector('.shop-picker-google-title').textContent).toBe('Google 地圖結果');
        type('');
        expect(doc.querySelector('.shop-picker-google-title').textContent).toContain('還沒在清單裡');
        type('yyy');
        type('');
        await new Promise(r => setTimeout(r, 450));
        expect(sent).toHaveLength(2); // 清掉的字不會再送出去查
    });

    it('拒絕定位：說明原因，清單照舊可用，按鈕可再按', async () => {
        geo((_, fail) => fail({ code: 1, message: 'denied' }));
        await press();
        expect(doc.getElementById('toastMsg').textContent).toContain('定位權限');
        expect(sent).toEqual([]);
        expect(doc.querySelectorAll('.shop-picker-list-item')).toHaveLength(3);
        expect(doc.querySelector('.shop-picker-near').disabled).toBe(false);
    });
});
