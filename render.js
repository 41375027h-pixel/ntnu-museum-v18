/* Perspective renderer shared by desktop and touch navigation. */
(() => {
  const near = .055, far = 115, lens = 1.16;
  const dot = (a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const diff = (a,b)=>a.map((v,i)=>v-b[i]);
  function triangles(data) {
    const colors = Object.fromEntries(Object.entries(data.colors).map(([name,c])=>
      [name,[1,3,5].map(i=>parseInt(c.slice(i,i+2),16)/255)]));
    const result=[];
    for(const mesh of data.parts) for(const indices of mesh.tris){
      const vertices=indices.map(i=>mesh.verts[i]);
      const [u,v]=[diff(vertices[1],vertices[0]),diff(vertices[2],vertices[0])];
      const n=[u[1]*v[2]-u[2]*v[1],u[2]*v[0]-u[0]*v[2],u[0]*v[1]-u[1]*v[0]];
      const length=Math.hypot(...n);
      if(length<1e-6)continue;
      const normal=n.map(k=>k/length);
      const gentleLight=.76+.21*Math.max(0,dot(normal,[-.32,-.53,.80]))+.12*Math.max(0,-normal[2]);
      const brightness=["light","modernLight","stageBlue","stageBlueLight","leaf"].includes(mesh.mat)?1.08:gentleLight;
      const color=colors[mesh.mat].map(x=>Math.min(1,x*brightness));
      const tile=mesh.kind==="floor" && normal[2]>.9 && mesh.mat!=="step";
      const finish=mesh.mat==="mineralPaint"?3:
        mesh.mat==="basalt"?(normal[2]>.5?4:6):mesh.mat==="matteCeiling"?5:
        mesh.mat==="washiPaint"?7:mesh.mat==="oakFloor"?8:mesh.mat==="warmCeiling"?9:
        mesh.mat==="transitionPaint"?10:mesh.mat==="transitionWood"?11:
        mesh.mat==="transitionCeiling"?12:mesh.mat==="transitionLight"?13:
        mesh.mat==="modernConcrete"?14:mesh.mat==="modernLimestone"?15:
        ["modernWall","modernStairWhite","modernCeiling"].includes(mesh.mat)?16:
        mesh.mat==="modernStair"?17:mesh.mat==="modernGraphite"||mesh.mat==="modernBaffle"?18:0;
      const surface=finish || (tile?1:mesh.kind==="wall"&&Math.abs(normal[2])<.2?2:0);
      result.push({vertices,normal,color,surface,exhibit:mesh.kind==="exhibit",glass:mesh.mat==="glass"});
    }
    return result;
  }
  function basis(yaw,pitch) {
    const sy=Math.sin(yaw),cy=Math.cos(yaw),sp=Math.sin(pitch),cp=Math.cos(pitch);
    return {right:[cy,-sy,0],up:[-sy*sp,-cy*sp,cp],forward:[sy*cp,cy*cp,sp]};
  }
  function shader(gl, type, source) {
    const s=gl.createShader(type);
    gl.shaderSource(s,source);
    gl.compileShader(s);
    if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));
    return s;
  }
  function webGL(canvas,faces) {
    const gl=canvas.getContext("webgl",{antialias:true,alpha:false});
    if(!gl)return null;
    const program=gl.createProgram();
    gl.attachShader(program,shader(gl,gl.VERTEX_SHADER,`
      attribute vec3 point; attribute vec3 color; attribute vec2 material;
      uniform vec3 eye, right, up, forward; uniform float ratio;
      varying vec3 vColor; varying vec3 world; varying vec2 finish; varying float depth;
      void main() {
        vec3 d=point-eye;
        float z=dot(d,forward);
        gl_Position=vec4(dot(d,right)*${lens}/ratio,dot(d,up)*${lens},1.000957*z-.11005,z);
        vColor=color; world=point; finish=material; depth=z;
      }
    `));
    gl.attachShader(program,shader(gl,gl.FRAGMENT_SHADER,`
      precision highp float;
      varying vec3 vColor; varying vec3 world; varying vec2 finish; varying float depth;
      uniform float opacity;
      float grainHash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*.1031);
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 p){
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(grainHash(i),grainHash(i+vec2(1,0)),f.x),
                   mix(grainHash(i+vec2(0,1)),grainHash(i+vec2(1,1)),f.x),f.y);
      }
      float wash(vec2 pos,vec2 center,vec2 radii){
        vec2 offset=(pos-center)/radii;
        return 1.0-smoothstep(.0,1.0,dot(offset,offset));
      }
      void main(){
        vec3 c = vColor;
        float surface=finish.x;
        if(surface>13.5){
          vec2 wallUV=vec2(finish.y>.5?world.y:world.x,world.z);
          float fineFade=1.0-smoothstep(3.0,18.0,depth);
          if(surface<14.5){
            float mottling=.045*(noise(world.xy*.72)-.5)+.022*(noise(world.xy*3.6)-.5);
            float grain=.014*(grainHash(floor(world.xy*125.0))-.5)*fineFade;
            float reflection=.095*wash(world.xy,vec2(-20.0,-9.1),vec2(5.4,1.6))
                            +.070*wash(world.xy,vec2(-15.9,-7.0),vec2(3.3,1.15));
            c*=1.0+mottling+grain+reflection;
          } else if(surface<15.5){
            vec2 stone=vec2(world.x*.998-world.y*.054,world.z);
            float row=floor(stone.y/.58);
            vec2 block=vec2(stone.x/1.22+mod(row,2.0)*.5,stone.y/.58);
            vec2 edge=min(fract(block),1.0-fract(block))*vec2(1.22,.58);
            float joint=1.0-smoothstep(.004,.020,min(edge.x,edge.y));
            float variation=.09*(grainHash(floor(block))-.5)
                           +.072*(noise(stone*5.0)-.5)+.029*(noise(stone*23.0)-.5)*fineFade;
            c*=.99+variation-.21*joint;
          } else if(surface<16.5){
            float light=max(wash(wallUV,vec2(-20.0,4.8),vec2(4.9,5.0)),
                            wash(wallUV,vec2(-12.8,5.4),vec2(3.7,4.1)));
            c*=1.035+.11*light+.014*(noise(wallUV*8.0)-.5)*fineFade;
          } else if(surface<17.5){
            float mineral=.034*(noise(vec2(world.x+world.z,world.y)*9.0)-.5);
            c*=1.04+mineral;
          }
          gl_FragColor=vec4(min(c,1.0),opacity);
          return;
        }
        float transition=world.x < -10.15 ? 1.0 : smoothstep(-5.58,.55,world.y);
        bool transitionSurface=surface>9.5;
        if(transitionSurface){
          if(surface<10.5){
            c*=mix(vec3(228.0,221.0,207.0)/vec3(152.0,118.0,107.0),vec3(1.0),transition);
            surface=7.0;
          } else if(surface<11.5){
            c*=mix(vec3(165.0,139.0,108.0)/vec3(128.0,99.0,77.0),vec3(1.0),transition);
            surface=8.0;
          } else if(surface<12.5){
            c*=mix(vec3(208.0,203.0,193.0)/vec3(129.0,115.0,108.0),vec3(1.0),transition);
            surface=9.0;
          } else {
            c*=mix(vec3(255.0,240.0,218.0)/vec3(243.0,214.0,181.0),vec3(1.0),transition);
            gl_FragColor=vec4(min(c,1.0),opacity);
            return;
          }
        }
        if(surface>6.5){
          float pool=.5+.5*cos((world.x-1.0)*1.05);
          float fineFade=1.0-smoothstep(3.0,14.0,depth);
          if(surface<7.5){
            vec2 uv=vec2(mix(world.x,world.y,finish.y),world.z);
            float plaster=.025*(noise(uv*6.0)-.5)
                         +.026*(noise(uv*109.0)-.5)*fineFade;
            float wallWash=pool*smoothstep(4.5,7.9,world.z);
            c*=.91+.13*wallWash+plaster;
          } else if(surface<8.5){
            // Long oak boards follow the room's X axis, with staggered ends.
            vec2 board=world.xy/vec2(2.25,.22);
            board.x+=mod(floor(board.y),3.0)/3.0;
            vec2 cell=floor(board), f=fract(board), border=min(f,1.0-f);
            float edge=min(border.x*2.25,border.y*.22);
            float seam=(1.0-smoothstep(.001,.005+min(.009,depth*.00055),edge))
                       *(1.0-smoothstep(10.0,28.0,depth));
            vec2 uv=world.xy;
            float bend=.65*noise(uv*vec2(1.7,9.0));
            float grain=noise(vec2(uv.x*2.6,uv.y*152.0+bend)+cell.y*3.43)-.5;
            float growth=noise(vec2(uv.x*.9,uv.y*29.0+bend))-.5;
            c*=.98+.10*(grainHash(cell)-.5)+.13*growth+.097*grain*fineFade
                 -.23*seam+.10*pool;
          } else {
            c*=.94+.08*pool+.013*(noise(world.xy*5.0)-.5);
          }
          gl_FragColor=vec4(min(c*vec3(1.023,1.0,.969)*(transitionSurface?mix(vec3(1.0),vec3(.90,.875,.84),transition):vec3(1.0)),1.0),opacity);
          return;
        }
        if(surface>2.5){
          float fineFade=1.0-smoothstep(2.0,10.0,depth);
          float softLight=max(wash(world.xy,vec2(-.7,-7.3),vec2(7.6,4.8)),
            max(wash(world.xy,vec2(10.5,-7.1),vec2(8.2,4.8)),
                wash(world.xy,vec2(20.2,-8.4),vec2(6.8,4.1))));
          if(surface<3.5){
            // Coarse trowel movement and restrained close-up mineral grain.
            float axis=finish.y;
            vec2 uv=vec2(mix(world.x,world.y,axis),world.z);
            float plaster=.035*(noise(uv*vec2(1.9,1.1))-.5)
                         +.044*(noise(uv*vec2(7.5,4.0))-.5)
                         +.048*(noise(uv*137.0)-.5)*fineFade;
            float wallWash=(.40+.60*smoothstep(.25,3.6,world.z))*softLight;
            c*=.72+wallWash*.32+plaster;
            c*=vec3(1.035,1.0,.950);
          } else if(surface<4.5 || surface>5.5){
            bool tread=surface<4.5;
            vec2 p=tread?world.xy:vec2(mix(world.x,world.y,finish.y),world.z);
            vec2 board=p/vec2(.98,.67);
            board.x+=mod(floor(board.y),2.0)*.5;
            vec2 f=fract(board), border=min(f,1.0-f);
            float edge=min(border.x*.98,border.y*.67);
            float joint=(1.0-smoothstep(.0018,.006+min(depth*.00068,.017),edge))
                        *(1.0-smoothstep(10.0,28.0,depth));
            float stone=.12*(noise(p*vec2(3.5,4.1))-.5)
                       +.083*(noise(p*19.0)-.5)
                       +.12*(noise(p*120.0)-.5)*fineFade
                       +.07*(grainHash(floor(board))-.5);
            // Gentle illumination on treads keeps the dark risers distinct.
            c*= (tread?.76:.68)+softLight*(tread?.20:.16)+stone-.20*joint;
            c*=vec3(1.025,1.0,.965);
          } else {
            c*=.70+softLight*.14+.028*(noise(world.xy*5.0)-.5);
          }
          gl_FragColor=vec4(c,opacity);
          return;
        }
        if(surface>.5 && surface<1.5){
          vec2 grid=abs(fract(world.xy/1.32+.5)-.5);
          float seam=1.0-smoothstep(.005,.016,max(0.0,min(grid.x,grid.y)));
          float wear=sin(world.x*17.4+world.y*9.8)*sin(world.y*16.7-world.x*11.7);
          c *= 1.0-.15*seam + .014*wear;
        }
        if(surface>1.5 && mod(world.z+.006,4.45)<.108) c *= .72;
        float fog=smoothstep(15.0,90.0,depth)*.18;
        gl_FragColor=vec4(mix(c,vec3(.74,.76,.72),fog),opacity);
      }
    `));
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    const uniforms=Object.fromEntries(["eye","right","up","forward","ratio","opacity"].map(n=>[n,gl.getUniformLocation(program,n)]));
    const attributes=Object.fromEntries(["point","color","material"].map(n=>[n,gl.getAttribLocation(program,n)]));
    const groups=[[],[],[]];
    for(const f of faces) for(const v of f.vertices){
      groups[f.glass?2:f.exhibit?1:0].push(...v,...f.color,f.surface,Math.abs(f.normal[0])>.65?1:0);
    }
    const buffers=groups.map(group=>{
      const buffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(group),gl.STATIC_DRAW);
      return {buffer,count:group.length/8};
    });
    const exhibitPass=MuseumExhibits.gpuPass(gl,shader,canvas,lens);
    gl.enable(gl.DEPTH_TEST);
    gl.clearColor(.54,.60,.56,1);
    return {
      resize(w,h){gl.viewport(0,0,w,h);},
      setExhibits(meshes){exhibitPass.set(meshes);},
      draw(eye,basis,exhibits){
        gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        gl.useProgram(program);
        for(const [key,v] of Object.entries({eye,...basis}))gl.uniform3fv(uniforms[key],v);
        gl.uniform1f(uniforms.ratio,canvas.width/canvas.height);
        const count=exhibits?3:1;
        for(let i=0;i<count;i++){
          if(i===2){
            exhibitPass.draw(eye,basis);
            gl.useProgram(program);
            gl.enable(gl.BLEND);
            gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
            gl.depthMask(false);
          }
          gl.uniform1f(uniforms.opacity,i===2?.22:1);
          gl.bindBuffer(gl.ARRAY_BUFFER,buffers[i].buffer);
          for(const [key,size,offset] of [["point",3,0],["color",3,12],["material",2,24]]){
            gl.enableVertexAttribArray(attributes[key]);
            gl.vertexAttribPointer(attributes[key],size,gl.FLOAT,false,32,offset);
          }
          gl.drawArrays(gl.TRIANGLES,0,buffers[i].count);
        }
        gl.depthMask(true);gl.disable(gl.BLEND);
        if(!exhibits)exhibitPass.draw(eye,basis);
      },
    };
  }
  function trimNear(points){
    const result=[];
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      if(a[2]>=near)result.push(a);
      if((a[2]>=near)!==(b[2]>=near)){
        const t=(near-a[2])/(b[2]-a[2]);
        result.push(a.map((v,i)=>i===2?near:v+(b[i]-v)*t));
      }
    }
    return result;
  }
  function software(canvas,faces){
    const ctx=canvas.getContext("2d",{alpha:false});
    let w,h,frame,background,depth;
    function resize(width,height){
      w=width;h=height;frame=ctx.createImageData(w,h);
      depth=new Float32Array(w*h);background=new Uint8ClampedArray(w*h*4);
      for(let y=0;y<h;y++) for(let i=y*w*4;i<(y+1)*w*4;i+=4){
        const t=y/h;
        background[i]=142-41*t;background[i+1]=159-45*t;background[i+2]=154-43*t;background[i+3]=255;
      }
    }
    const fraction = value => value - Math.floor(value);
    function hash(x,y){
      let n=Math.imul(x,374761393)+Math.imul(y,668265263)|0;
      n=Math.imul(n^(n>>>13),1274126177);
      return ((n^(n>>>16))>>>0)/4294967296;
    }
    function noise(x,y){
      const i=Math.floor(x),j=Math.floor(y);
      let a=x-i,b=y-j;
      a=a*a*(3-2*a);b=b*b*(3-2*b);
      const h=hash(i,j),k=hash(i,j+1);
      return (h+(hash(i+1,j)-h)*a)*(1-b)+(k+(hash(i+1,j+1)-k)*a)*b;
    }
    function wash(x,y,cx,cy,rx,ry){
      const t=Math.min(1,((x-cx)/rx)**2+((y-cy)/ry)**2);
      return 1-t*t*(3-2*t);
    }
    const transitionTones=[
      [228/152,221/118,207/107],[165/128,139/99,108/77],
      [208/129,203/115,193/108],[255/243,240/214,218/181]
    ];
    function transitionAmount(y){
      const t=Math.max(0,Math.min(1,(y+5.58)/6.13));
      return t*t*(3-2*t);
    }
    function materialShade(surface,axis,x,y,z,depth){
      if(surface>=14){
        const u=axis?y:x, detail=Math.max(0,Math.min(1,(18-depth)/15));
        if(surface===14)return 1+.045*(noise(x*.72,y*.72)-.5)+.022*(noise(x*3.6,y*3.6)-.5)
          +.014*(hash(Math.floor(x*125),Math.floor(y*125))-.5)*detail
          +.095*wash(x,y,-20,-9.1,5.4,1.6)+.070*wash(x,y,-15.9,-7,3.3,1.15);
        if(surface===15){
          const stone=x*.998-y*.054, row=z/.58;
          const block=stone/1.22+(Math.floor(row)%2)*.5;
          const edge=Math.min(Math.abs(block-Math.round(block))*1.22,Math.abs(row-Math.round(row))*.58);
          return .99+.09*(hash(Math.floor(block),Math.floor(row))-.5)+.072*(noise(stone*5,z*5)-.5)
            +.029*(noise(stone*23,z*23)-.5)*detail-.21*Math.max(0,1-edge/.020);
        }
        if(surface===16)return 1.035+.11*Math.max(wash(u,z,-20,4.8,4.9,5),wash(u,z,-12.8,5.4,3.7,4.1))
          +.014*(noise(u*8,z*8)-.5)*detail;
        return surface===17?1.04+.034*(noise((x+z)*9,y*9)-.5):1;
      }
      if(surface===13)return 1;
      if(surface>=10)surface-=3;
      const light=Math.max(wash(x,y,-.7,-7.3,7.6,4.8),wash(x,y,10.5,-7.1,8.2,4.8),
                           wash(x,y,20.2,-8.4,6.8,4.1));
      const detail=Math.max(0,Math.min(1,(10-depth)/8));
      if(surface>=7){
        const pool=.5+.5*Math.cos((x-1)*1.05);
        if(surface===7){
          const u=axis?y:x;
          return .91+.13*pool*Math.max(0,Math.min(1,(z-4.5)/3.4))
            +.025*(noise(u*6,z*6)-.5)+.026*(hash(Math.floor(u*109),Math.floor(z*109))-.5)*detail;
        }
        if(surface===9)return .94+.08*pool+.013*(noise(x*5,y*5)-.5);
        const by=y/.22,row=Math.floor(by),bx=x/2.25+((row%3+3)%3)/3;
        const fx=fraction(bx),fy=fraction(by);
        const edge=Math.min(fx*2.25,(1-fx)*2.25,fy*.22,(1-fy)*.22);
        const seam=(1-Math.max(0,Math.min(1,(edge-.001)/(.004+Math.min(.009,depth*.00055)))))
          *Math.max(0,Math.min(1,(28-depth)/18));
        const bend=.65*noise(x*1.7,y*9);
        const grain=noise(x*2.6+row*3.43,y*152+bend+row*3.43)-.5;
        const growth=noise(x*.9,y*29+bend)-.5;
        return .98+.10*(hash(Math.floor(bx),row)-.5)+.13*growth+.097*grain*detail-.23*seam+.10*pool;
      }
      if(surface===3){
        const u=axis?y:x;
        const grain=.035*(noise(u*1.9,z*1.1)-.5)+.044*(noise(u*7.5,z*4)-.5)
              +.048*(hash(Math.floor(u*137),Math.floor(z*137))-.5)*detail;
        return .72+(.40+.60*Math.max(0,Math.min(1,(z-.25)/3.35)))*light*.32+grain;
      }
      if(surface===5)return .70+.14*light+.028*(noise(x*5,y*5)-.5);
      const tread=surface===4, u=tread?x:axis?y:x, v=tread?y:z;
      const by=v/.67, row=Math.floor(by), bx=u/.98+(row&1)*.5;
      const fx=fraction(bx),fy=fraction(by);
      const edge=Math.min(fx*.98,(1-fx)*.98,fy*.67,(1-fy)*.67);
      const joint=(1-Math.max(0,Math.min(1,(edge-.0018)/(.0042+Math.min(depth*.00068,.017)))))
                  *Math.max(0,Math.min(1,(28-depth)/18));
      const stone=.12*(noise(u*3.5,v*4.1)-.5)+.083*(noise(u*19,v*19)-.5)
                  +.12*(hash(Math.floor(u*120),Math.floor(v*120))-.5)*detail
                  +.07*(hash(Math.floor(bx),row)-.5);
      return (tread?.76:.68)+light*(tread?.20:.16)+stone-.20*joint;
    }
    function raster(a,b,c,color,alpha,surface,axis){
      const det=(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      if(Math.abs(det)<.005)return;
      const l=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),
        r=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],c[0]))),
        t=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),
        d=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],c[1])));
      const bu=(c[1]-a[1])/det,bv=(a[0]-c[0])/det,cu=(a[1]-b[1])/det,cv=(b[0]-a[0])/det;
      const pix=frame.data,dz=b[2]-a[2],ez=c[2]-a[2];
      const dx=b[3]-a[3],ex=c[3]-a[3],dy=b[4]-a[4],ey=c[4]-a[4],dh=b[5]-a[5],eh=c[5]-a[5];
      const tile=surface===1, baseboard=surface===2;
      for(let y=t;y<=d;y++){
        let u=(l+.5-a[0])*bu+(y+.5-a[1])*bv,v=(l+.5-a[0])*cu+(y+.5-a[1])*cv;
        for(let x=l,i=y*w+l;x<=r;x++,i++,u+=bu,v+=cu){
          if(u<-.00001||v<-.00001||u+v>1.00001)continue;
          const z=a[2]+dz*u+ez*v;
          if(z<=depth[i])continue;
          const j=i*4;
          if(alpha===1){
            let shade=1;
            if(surface>=3){
              shade=materialShade(surface,axis,(a[3]+dx*u+ex*v)/z,(a[4]+dy*u+ey*v)/z,
                                  (a[5]+dh*u+eh*v)/z,1/z);
            }
            if(tile){
              const gx=(a[3]+dx*u+ex*v)/(z*1.32),gy=(a[4]+dy*u+ey*v)/(z*1.32);
              if (z>.065 && (Math.abs(gx-Math.round(gx))<.008 || Math.abs(gy-Math.round(gy))<.008))shade=.84;
            }
            if(baseboard){
              const worldZ=(a[5]+dh*u+eh*v)/z+.006;
              if (worldZ%4.45<.104 && worldZ>=0)shade=.74;
            }
            if(surface>=10&&surface<14){
              const t=(a[3]+dx*u+ex*v)/z < -10.15 ? 1 : transitionAmount((a[4]+dy*u+ey*v)/z);
              const start=transitionTones[surface-10];
              for(let channel=0;channel<3;channel++){
                const warm=surface===13?1:[.90,.875,.84][channel];
                pix[j+channel]=color[channel]*shade*(start[channel]+(1-start[channel])*t)*(1+(warm-1)*t);
              }
            }else{
              pix[j]=color[0]*shade;pix[j+1]=color[1]*shade;pix[j+2]=color[2]*shade;
            }
            depth[i]=z;
          }else{
            pix[j]=pix[j]*(1-alpha)+color[0]*alpha;
            pix[j+1]=pix[j+1]*(1-alpha)+color[1]*alpha;
            pix[j+2]=pix[j+2]*(1-alpha)+color[2]*alpha;
          }
        }
      }
    }
    let exhibitFaces=[];
    function draw(eye,axes,exhibits){
      frame.data.set(background);depth.fill(0);
      const k=h*.5*lens;
      const project=([x,y,z,wx,wy,wz])=>[w*.5+x*k/z,h*.5-y*k/z,1/z,wx/z,wy/z,wz/z];
      const scene=MuseumExhibits.visible(eye)&&exhibitFaces.length?faces.concat(exhibitFaces):faces;
      for(const opaque of [true,false]) for(const f of scene){
        if(Boolean(f.glass)===opaque || (f.exhibit&&!exhibits))continue;
        if(!f.doubleSide&&dot(f.normal,diff(eye,f.vertices[0]))<0)continue;
        const view=f.vertices.map(v=>{
          const d=diff(v,eye);
          return [dot(d,axes.right),dot(d,axes.up),dot(d,axes.forward),...v];
        });
        if(view.every(p=>p[2]<near || p[2]>far))continue;
        const clipped=trimNear(view).map(project);
        if(clipped.length<3)continue;
        const warmth=f.surface>=7&&f.surface<14?[1.023,1,.969]:f.surface===3?[1.035,1,.95]:[4,6].includes(f.surface)?[1.025,1,.965]:[1,1,1];
        const color=f.color.map((v,i)=>v*255*warmth[i]);
        for(let i=1;i+1<clipped.length;i++)raster(clipped[0],clipped[i],clipped[i+1],color,opaque?1:.20,f.surface,Math.abs(f.normal[0])>.65);
      }
      ctx.putImageData(frame,0,0);
    }
    return {resize,draw,setExhibits(meshes){exhibitFaces=MuseumExhibits.softwareFaces(meshes);}};
  }
  function create(canvas,data){
    const faces=triangles(data);
    let renderer=webGL(canvas,faces);
    const gpu=Boolean(renderer);
    if(!gpu)renderer=software(canvas,faces);
    return {
      gpu,
      setExhibits(meshes){renderer.setExhibits(meshes);},
      resize(){
        const scale=gpu?Math.min(1.55,devicePixelRatio||1):Math.min(1,920/canvas.clientWidth,585/canvas.clientHeight);
        const width=Math.max(1,Math.round(canvas.clientWidth*scale));
        const height=Math.max(1,Math.round(canvas.clientHeight*scale));
        canvas.width=width;canvas.height=height;renderer.resize(width,height);
      },
      draw(eye,yaw,pitch,exhibits){renderer.draw(eye,basis(yaw,pitch),exhibits);},
      project(point,eye,yaw,pitch){
        const axes=basis(yaw,pitch),d=diff(point,eye),z=dot(d,axes.forward);
        if(z<near)return null;
        const width=canvas.clientWidth,height=canvas.clientHeight,k=height*.5*lens/z;
        return [width*.5+dot(d,axes.right)*k,height*.5-dot(d,axes.up)*k,z];
      }
    };
  }
  globalThis.MuseumRenderer={create};
})();
