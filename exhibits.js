/* Prebaked meshes and material samples from the exhibit model sources. */
(() => {
  const entries = [
    {id:10,title:"10 號 金銅蓮華唐草文金剛盤",x:1.24,y:-7.18,top:5.51},
    {id:11,title:"11 號 金銅五大明王五鈷鈴",x:-1.12,y:-7.18,top:6.134},
  ];
  const visible = eye => eye[2]>4.46 && eye[2]<8.2 &&
    Math.hypot(eye[0],eye[1]+7.18)<15;

  async function load() {
    return Promise.all(entries.map(async ({id})=>{
      const response=await fetch("exhibit-"+id+".bin?v=20261206a");
      if(!response.ok)throw Error("展品 "+id+" 載入失敗");
      const buffer=await response.arrayBuffer();
      const [vertices,indices]=new Uint32Array(buffer,0,2);
      if(buffer.byteLength!==8+vertices*44+indices*2 || indices%3!==0)throw Error("展品網格資料不完整");
      return {vertices:new Float32Array(buffer,8,vertices*11),
              indices:new Uint16Array(buffer,8+vertices*44,indices)};
    }));
  }

  function gpuPass(gl,compile,canvas,lens) {
    const program=gl.createProgram();
    gl.attachShader(program,compile(gl,gl.VERTEX_SHADER,`
      attribute vec3 point, normal, color;
      attribute vec2 pbr;
      uniform vec3 eye, right, up, forward;
      uniform float ratio;
      varying vec3 world, n, base;
      varying vec2 alloy;
      void main(){
        vec3 d=point-eye;
        float z=dot(d,forward);
        gl_Position=vec4(dot(d,right)*${lens}/ratio,dot(d,up)*${lens},1.000957*z-.11005,z);
        world=point; n=normal; base=color; alloy=pbr;
      }`));
    gl.attachShader(program,compile(gl,gl.FRAGMENT_SHADER,`
      precision highp float;
      uniform vec3 eye;
      varying vec3 world,n,base;
      varying vec2 alloy;
      void main(){
        vec3 N=normalize(n);
        if(!gl_FrontFacing) N=-N;
        vec3 center=vec3(world.x>0.0?1.24:-1.12,-6.74,7.25);
        vec3 L=normalize(center-world);
        vec3 V=normalize(eye-world);
        float diffuse=max(dot(N,L),0.0);
        float metal=alloy.y;
        float roughness=clamp(alloy.x,.25,1.0);
        float sheen=pow(max(0.0,dot(N,normalize(L+V))),mix(64.0,5.0,roughness));
        float fill=max(dot(N,vec3(-.7,-.7,.14)),0.0);
        vec3 warm=vec3(1.0,.92,.79);
        vec3 color=base*(.69 + (.68-.27*metal)*diffuse + .18*fill)
                  +(base*.55+.16)*warm*sheen*(.4+.6*metal);
        gl_FragColor=vec4(min(color,1.0),1.0);
      }`));
    gl.linkProgram(program);
    if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(program));
    const uniforms=Object.fromEntries(["eye","right","up","forward","ratio"].map(key=>[key,gl.getUniformLocation(program,key)]));
    const layout=[["point",3,0],["normal",3,12],["color",3,24],["pbr",2,36]]
      .map(([key,size,offset])=>[gl.getAttribLocation(program,key),size,offset]);
    let buffers=[];
    return {
      set(meshes){
        buffers=meshes.map(mesh=>{
          const vertex=gl.createBuffer(), index=gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
          gl.bufferData(gl.ARRAY_BUFFER,mesh.vertices,gl.STATIC_DRAW);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
          gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,mesh.indices,gl.STATIC_DRAW);
          return {vertex,index,count:mesh.indices.length};
        });
      },
      draw(eye,axes){
        if(!buffers.length||!visible(eye))return;
        gl.useProgram(program);
        for(const [key,value] of Object.entries({eye,...axes}))gl.uniform3fv(uniforms[key],value);
        gl.uniform1f(uniforms.ratio,canvas.width/canvas.height);
        for(const {vertex,index,count} of buffers){
          gl.bindBuffer(gl.ARRAY_BUFFER,vertex);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,index);
          for(const [location,size,offset] of layout){
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location,size,gl.FLOAT,false,44,offset);
          }
          gl.drawElements(gl.TRIANGLES,count,gl.UNSIGNED_SHORT,0);
        }
        for(const [location] of layout)gl.disableVertexAttribArray(location);
      },
    };
  }

  function softwareFaces(meshes){
    return meshes.flatMap(({vertices,indices})=>{
      const points=[],normals=[],colors=[];
      for(let i=0;i<vertices.length;i+=11){
        points.push(Array.from(vertices.subarray(i,i+3)));
        normals.push(Array.from(vertices.subarray(i+3,i+6)));
        colors.push(Array.from(vertices.subarray(i+6,i+9)));
      }
      const faces=[];
      for(let i=0;i<indices.length;i+=3){
        const ids=indices.subarray(i,i+3);
        const normal=normals[ids[0]];
        const light=.76+.64*Math.max(0,.28*normal[1]+.96*normal[2]);
        faces.push({vertices:Array.from(ids,id=>points[id]),normal,
          color:colors[ids[0]].map((c,ch)=>Math.min(1,(c+colors[ids[1]][ch]+colors[ids[2]][ch])/3*light)),
          surface:0,doubleSide:true});
      }
      return faces;
    });
  }
  globalThis.MuseumExhibits = {entries,visible,load,gpuPass,softwareFaces};
})();
