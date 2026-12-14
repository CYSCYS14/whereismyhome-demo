/* Synthetic listings. No production dataset or endpoint. */
(() => {
  const make = (id, houseNm, sido, sgg, householdType, price, marketPrice, samples, scope) => {
    const isGeneral = householdType === '민영';
    const unit = { type: '전용 84㎡', exclusiveM2: 84, supplyM2: 110, general: 10, special: isGeneral ? 6 : 0, total: isGeneral ? 16 : 10, priceManwon: price, compare: { estMarketManwon: marketPrice, discountPct: (1 - price / marketPrice) * 100, samples } };
    return { id, houseNm, sido, sgg, dong: '', supplyAddr: '가상 위치', supplyScale: '가상 공급 예시', kind: isGeneral ? 'APT' : '무순위', householdType, specialSupply: false, schedule: {}, applyPeriod: '가상 일정', regionScope: scope, regionSummary: scope === 'nationwide' ? '전국 예시' : '수도권 예시', allowedAreas: scope === 'nationwide' ? ['전국'] : ['수도권'], minPriceManwon: price, maxPriceManwon: price, repPriceManwon: price, repType: unit.type, generalUnits: unit.general, specialUnits: unit.special, totalUnits: unit.total, regulated: { is: false }, units: [unit], market: { key: '가상 거래 표본', level: 'region', samples, medM2: marketPrice / unit.exclusiveM2 } };
  };
  globalThis.WMH_DEMO = {
    notices: [
      make('DEMO-001', '가상 단지 A', '서울특별시', '마포구', '민영', 63000, 72000, 12, 'metro'),
      make('DEMO-002', '가상 단지 B', '경기도', '수원시', '임의공급', 44000, 41000, 5, 'nationwide'),
      make('DEMO-003', '가상 단지 C', '인천광역시', '연수구', '무순위(사후)', 46000, 53000, 2, 'metro')
    ],
    regions: { sidos: ['서울특별시', '경기도', '인천광역시'], sigungu: { '서울특별시': ['마포구'], '경기도': ['수원시'], '인천광역시': ['연수구'] } }
  };
})();
