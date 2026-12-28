export interface Credit { title: string; author: string; license: string; url: string; changes?: string }

export const CREDITS: Credit[] = [
  {
    title: 'Car Concept', author: 'Eric Chadwick, Darmstadt Graphics Group GmbH (© 2024)', license: 'CC BY 4.0',
    url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/CarConcept',
    changes: 'Changed: logos removed, reduced, new paint, tyres and rally parts',
  },
  { title: 'Ground textures, tyres, barriers, stones, grass and tree cards', author: 'Poly Haven', license: 'CC0', url: 'https://polyhaven.com' },
  { title: 'Spaichingen Hill (sky)', author: 'Andreas Mischok, Poly Haven', license: 'CC0', url: 'https://polyhaven.com/a/spaichingen_hill' },
];
