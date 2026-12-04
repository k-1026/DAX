type Rect = {left:number;top:number;width:number;height:number};
type Size = {width:number;height:number};

export function placeTutorial(hole:Rect, viewport:Size, measuredCard:Size) {
  const gap = 12;
  const cardWidth = Math.min(measuredCard.width,viewport.width-24);
  const cardHeight = Math.min(measuredCard.height,viewport.height-24);
  const x = Math.max(12,Math.min(hole.left,viewport.width-cardWidth-12));
  const y = Math.max(12,Math.min(hole.top,viewport.height-cardHeight-12));
  const options = [
    {left:x,top:hole.top+hole.height+gap},
    {left:x,top:hole.top-cardHeight-gap},
    {left:hole.left+hole.width+gap,top:y},
    {left:hole.left-cardWidth-gap,top:y},
  ];
  const fits = options.find(card=>card.left>=12 && card.top>=12 && card.left+cardWidth<=viewport.width-12 && card.top+cardHeight<=viewport.height-12);
  if(fits) return {card:fits,spotlight:hole};

  // 대상이 화면보다 크면 하단에 안내창 전용 공간을 확보한다.
  const bottomCard = {left:x,top:viewport.height-cardHeight-12};
  const visibleHeight = Math.max(0,Math.min(hole.top+hole.height,bottomCard.top-gap)-hole.top);
  if(visibleHeight>=40) return {card:bottomCard,spotlight:{...hole,height:visibleHeight}};
  const top = Math.max(hole.top,12+cardHeight+gap);
  return {card:{left:x,top:12},spotlight:{...hole,top,height:Math.max(0,hole.top+hole.height-top)}};
}
