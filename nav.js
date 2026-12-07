/* Navigation against the traced walk surfaces and architectural solids. */
(() => {
  const radius = .19;
  const cellSize = 2;
  const cellKey = (x, y) => Math.floor(x / cellSize) + "," + Math.floor(y / cellSize);
  function spatialIndex(items) {
    const cells = new Map();
    for (const item of items) {
      const {minX,minY,maxX,maxY} = item;
      for (let i = Math.floor(minX / cellSize); i <= Math.floor(maxX / cellSize); i++) {
        for (let j = Math.floor(minY / cellSize); j <= Math.floor(maxY / cellSize); j++) {
          const key = i + "," + j;
          if (!cells.has(key)) cells.set(key, []);
          cells.get(key).push(item);
        }
      }
    }
    return (x, y) => cells.get(cellKey(x,y)) ?? [];
  }
  function bounds(poly, padding = 0) {
    return {
      minX: Math.min(...poly.map(p => p[0])) - padding,
      maxX: Math.max(...poly.map(p => p[0])) + padding,
      minY: Math.min(...poly.map(p => p[1])) - padding,
      maxY: Math.max(...poly.map(p => p[1])) + padding,
    };
  }
  function inside(poly,x,y) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a,b] = poly[i], [c,d] = poly[j];
      if ((b > y) !== (d > y) && x < (c-a)*(y-b)/(d-b)+a) hit = !hit;
    }
    return hit;
  }
  function near(item,x,y) {
    if (x < item.minX || x > item.maxX || y < item.minY || y > item.maxY) return false;
    const poly = item.poly;
    if (inside(poly,x,y)) return true;
    const limit = radius * radius;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [a,b] = poly[i], [c,d] = poly[j];
      const dx = c-a, dy = d-b, len2 = dx*dx+dy*dy;
      if (len2 < 1e-9) continue;
      const p = Math.max(0,Math.min(1,((x-a)*dx+(y-b)*dy)/len2));
      if ((x-a-p*dx)**2 + (y-b-p*dy)**2 < limit) return true;
    }
    return false;
  }
  function create(data) {
    const surfaceIndex = spatialIndex(data.surfaces.map(([z,poly]) => ({z,poly,...bounds(poly)})));
    const solidIndex = spatialIndex(data.solids.map(([low,high,poly,display,step]) =>
      ({low,high,poly,display,step,...bounds(poly,radius)})));
    function heights(x,y) {
      return surfaceIndex(x,y).filter(s => x>=s.minX && x<=s.maxX && y>=s.minY && y<=s.maxY &&
        inside(s.poly,x,y)).map(s=>s.z).sort((a,b)=>b-a);
    }
    function blocked(x,y,z,display) {
      return solidIndex(x,y).some(s => (!s.display || display) && s.low<z+1.76 &&
        s.high>z+.055 && (!s.step || s.high>z+.278) && near(s,x,y));
    }
    function tryStep(x,y,z,display) {
      const ground = heights(x,y).find(h=>h<=z+.277 && h>=z-.29);
      if(ground===undefined || blocked(x,y,ground,display)) return null;
      return ground;
    }
    function move(p,dx,dy,display) {
      for (const [mx,my] of [[dx,dy],[dx,0],[0,dy]]) {
        if (!mx && !my) continue;
        const x=p.x+mx,y=p.y+my, z=tryStep(x,y,p.z,display);
        if (z!==null) return {x,y,z};
      }
      return p;
    }
    return {move,heights,blocked,tryStep};
  }
  globalThis.MuseumNavigation = {create};
})();
