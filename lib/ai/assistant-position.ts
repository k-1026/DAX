export function clampAssistantPosition(position:{right:number;bottom:number},viewport:{width:number;height:number}) {
  return {
    right:Math.max(8,Math.min(position.right,Math.max(8,viewport.width-168))),
    bottom:Math.max(8,Math.min(position.bottom,Math.max(8,viewport.height-228))),
  };
}
