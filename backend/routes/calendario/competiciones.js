const express = require('express');
const router = express.Router();
const Competicion = require('../../models/calendario/competicion');
const auth = require('../../middleware/auth'); // Autenticación si es necesario
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const mongoose = require('mongoose');

const BASE_URL = process.env.BASE_URL || 'http://localhost:3000';
const UPLOAD_DIR = path.join(__dirname, '..', '..', 'uploads', 'competiciones');

// Asegurarse de que el directorio existe
if (!fs.existsSync(UPLOAD_DIR)) {
    fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

// Configuración de multer para almacenar archivos
const storage = multer.diskStorage({
    destination: function (req, file, cb) {
        cb(null, UPLOAD_DIR);
    },
    filename: function (req, file, cb) {
        const safeOriginalName = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
        cb(null, Date.now() + '-' + safeOriginalName);
    }
});

const upload = multer({ 
    storage: storage,
    limits: { fileSize: 10 * 1024 * 1024 } // 10MB
});

const uploadFields = upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'enlaces_files', maxCount: 5 }
]);


// Obtener todas las competiciones
router.get('/', async (req, res) => {
    try {
        const competiciones = await Competicion.find()
            .populate('disciplina', 'nombre slug color icono')
            .sort({ fecha: -1 }); // Ordenar por fecha descendente
        res.json(competiciones);
    } catch (err) {
        res.status(500).json({ message: err.message });
    }
});

// Obtener una competición específica por ID
router.get('/:id', async (req, res) => {
    try {
        const competicion = await Competicion.findById(req.params.id);
        if (!competicion) {
            return res.status(404).json({ msg: 'Competición no encontrada' });
        }
        res.json(competicion);
    } catch (error) {
        res.status(500).json({ msg: 'Error en el servidor', error });
    }
});

// Añadir una nueva competición
const ObjectId = require('mongoose').Types.ObjectId;

router.post('/', auth, (req, res, next) => {
    if (!req.user.userTypes.includes('Admin') && !req.user.userTypes.includes('Editor')) {
        return res.status(403).json({ message: 'Se requiere rol Admin o Editor' });
    }
    next();
}, uploadFields, async (req, res) => {
    try {
        const { nombre, fecha, lugar, descripcion, tipo } = req.body;
        let { pruebas, categorias } = req.body;

        // Parsear pruebas y categorias si vienen como string (multipart/form-data)
        if (typeof pruebas === 'string') {
            try {
                pruebas = JSON.parse(pruebas);
            } catch (e) {
                pruebas = pruebas.split(',').filter(id => id.trim());
            }
        }
        
        if (typeof categorias === 'string') {
            try {
                categorias = JSON.parse(categorias);
            } catch (e) {
                categorias = categorias.split(',').filter(id => id.trim());
            }
        }

        // Asegurar que son arrays
        pruebas = Array.isArray(pruebas) ? pruebas : [];
        categorias = Array.isArray(categorias) ? categorias : [];

        // Parsear enlaces
        let enlaces = [];
        if (req.body.enlaces) {
            try {
                enlaces = JSON.parse(req.body.enlaces);
            } catch (e) {
                enlaces = [];
            }
        }

        // Procesar archivos de enlaces
        const enlaceFiles = req.files['enlaces_files'] || [];
        let fileIndex = 0;
        const processedEnlaces = enlaces.map(enlace => {
            if (enlace.tipo === 'file' && enlace.valor === 'NEW_FILE') {
                if (enlaceFiles[fileIndex]) {
                    const newEnlace = { ...enlace, valor: `${BASE_URL}/uploads/competiciones/${enlaceFiles[fileIndex].filename}` };
                    fileIndex++;
                    return newEnlace;
                }
                return null; // Si se esperaba un archivo y no llegó
            }
            return enlace;
        }).filter(Boolean); // Eliminar nulos


        let pruebaIds;
        try {
            pruebaIds = pruebas.filter(id => id && mongoose.Types.ObjectId.isValid(id)).map(id => new ObjectId(id));
        } catch (error) {
            return res.status(400).json({ message: 'Invalid ObjectId format for pruebas' });
        }

        let categoriaIds;
        try {
            categoriaIds = categorias.filter(id => id && mongoose.Types.ObjectId.isValid(id)).map(id => new ObjectId(id));
        } catch (error) {
            return res.status(400).json({ message: 'Invalid ObjectId format for categorias' });
        }

        // Imagen
        const mainImageFile = req.files['image'] ? req.files['image'][0] : null;
        const imageUrl = mainImageFile ? `${BASE_URL}/uploads/competiciones/${mainImageFile.filename}` : null;

        const competicion = new Competicion({
            nombre,
            fecha,
            lugar,
            descripcion,
            tipo,
            disciplina: req.body.disciplina || null,
            categorias: categoriaIds,
            pruebas: pruebaIds,
            imageUrl,
            enlaces: processedEnlaces,
        });

        const nuevaCompeticion = await competicion.save();
        res.status(201).json(nuevaCompeticion);
    } catch (err) {
        console.error('Error al crear competición:', err);
        // Si hay un error y se subió un archivo, eliminarlo
        if (req.files) {
            if (req.files.image) {
                fs.unlinkSync(req.files.image[0].path);
            }
            if (req.files.enlaces_files) { req.files.enlaces_files.forEach(f => fs.unlinkSync(f.path)); }
        }
        res.status(400).json({ message: err.message });
    }
});

// Editar una competición (ruta protegida)
router.put('/:id', auth, (req, res, next) => {
    if (!req.user.userTypes.includes('Admin') && !req.user.userTypes.includes('Editor')) {
        return res.status(403).json({ message: 'Se requiere rol Admin o Editor' });
    }
    next();
}, uploadFields, async (req, res) => {
    try {
        const competicion = await Competicion.findById(req.params.id);
        if (!competicion) {
            return res.status(404).json({ msg: 'Competición no encontrada' });
        }

        const oldEnlaces = competicion.enlaces || [];

        // Actualizar los datos básicos de la competición
        competicion.nombre = req.body.nombre || competicion.nombre;
        competicion.fecha = req.body.fecha || competicion.fecha;
        competicion.lugar = req.body.lugar || competicion.lugar;
        competicion.descripcion = req.body.descripcion || competicion.descripcion;
        competicion.tipo = req.body.tipo || competicion.tipo;

        // Manejar las pruebas y categorías
        if (req.body.pruebas) {
            try {
                if (Array.isArray(req.body.pruebas)) {
                    competicion.pruebas = req.body.pruebas.map(id => new ObjectId(id));
                }
            } catch (error) {
                console.error('Error al procesar pruebas:', error);
            }
        }

        if (req.body.categorias) {
            try {
                if (Array.isArray(req.body.categorias)) {
                    competicion.categorias = req.body.categorias.map(id => new ObjectId(id));
                }
            } catch (error) {
                console.error('Error al procesar categorías:', error);
            }
        }

        // Actualizar enlaces
        if (req.body.enlaces !== undefined) {
            let nuevosEnlaces = [];
            try {
                nuevosEnlaces = JSON.parse(req.body.enlaces);
            } catch (e) {
                nuevosEnlaces = [];
            }

            // Procesar archivos de enlaces subidos
            const enlaceFiles = req.files['enlaces_files'] || [];
            let fileIndex = 0;
            const processedEnlaces = nuevosEnlaces.map(enlace => {
                if (enlace.tipo === 'file' && enlace.valor === 'NEW_FILE') {
                    if (enlaceFiles[fileIndex]) {
                        const newEnlace = { ...enlace, valor: `${BASE_URL}/uploads/competiciones/${enlaceFiles[fileIndex].filename}` };
                        fileIndex++;
                        return newEnlace;
                    }
                    return null;
                }
                return enlace;
            }).filter(Boolean);

            // Identificar y eliminar archivos de enlaces antiguos que ya no se usan
            const nuevosValoresFicheros = processedEnlaces.filter(e => e.tipo === 'file' && e.valor).map(e => e.valor);
            oldEnlaces.forEach(oldEnlace => {
                if (oldEnlace.tipo === 'file' && oldEnlace.valor && !nuevosValoresFicheros.includes(oldEnlace.valor)) {
                    const oldFilename = oldEnlace.valor.split('/').pop();
                    const oldFilePath = path.join(UPLOAD_DIR, oldFilename);
                    if (fs.existsSync(oldFilePath)) {
                        fs.unlinkSync(oldFilePath);
                    }
                }
            });

            competicion.enlaces = processedEnlaces;
        }

        // Actualizar disciplina
        competicion.disciplina = req.body.disciplina || null;

        // Manejar la imagen
        const mainImageFile = req.files['image'] ? req.files['image'][0] : null;
        if (mainImageFile) {
            if (competicion.imageUrl) {
                const oldFilename = competicion.imageUrl.split('/').pop();
                const oldImagePath = path.join(UPLOAD_DIR, oldFilename);
                if (fs.existsSync(oldImagePath)) { fs.unlinkSync(oldImagePath); }
            }
            // Actualizar con la nueva imagen
            competicion.imageUrl = `${BASE_URL}/uploads/competiciones/${mainImageFile.filename}`;
        } else if (req.body.existingImage === 'null') { // Si se eliminó la imagen en el frontend
            competicion.imageUrl = null;
        }

        await competicion.save();
        res.json(competicion);
    } catch (error) {
        console.error('Error al actualizar competición:', error);
        // Si hay un error y se subió un archivo, eliminarlo
        if (req.files) {
            if (req.files.image) {
                fs.unlinkSync(req.files.image[0].path);
            }
            if (req.files.enlaces_files) { req.files.enlaces_files.forEach(f => fs.unlinkSync(f.path)); }
        }
        res.status(500).json({ msg: 'Error en el servidor', error: error.message });
    }
});

// Eliminar una competición (ruta protegida)
router.delete('/:id', auth, (req, res, next) => {
    if (!req.user.userTypes.includes('Admin') && !req.user.userTypes.includes('Editor')) {
        return res.status(403).json({ message: 'Se requiere rol Admin o Editor' });
    }
    next();
}, async (req, res) => {
    try {
        const competicion = await Competicion.findById(req.params.id);
        if (!competicion) {
            return res.status(404).json({ msg: 'Competición no encontrada' });
        }

        // Eliminar la imagen asociada si existe
        if (competicion.imageUrl) {
            const filename = competicion.imageUrl.split('/').pop();
            const imagePath = path.join(UPLOAD_DIR, filename);
            if (fs.existsSync(imagePath)) {
                fs.unlinkSync(imagePath);
            }
        }

        // Eliminar archivos de enlaces asociados
        if (competicion.enlaces && competicion.enlaces.length > 0) {
            competicion.enlaces.forEach(enlace => {
                if (enlace.tipo === 'file' && enlace.valor) {
                    const filename = enlace.valor.split('/').pop();
                    const filePath = path.join(UPLOAD_DIR, filename);
                    if (fs.existsSync(filePath)) { fs.unlinkSync(filePath); }
                }
            });
        }

        await competicion.deleteOne();
        res.status(200).json({ msg: 'Competición eliminada' });
    } catch (err) {
        console.error('Error al eliminar competición:', err);
        res.status(500).json({ msg: 'Error en el servidor', error: err.message });
    }
});

module.exports = router;
