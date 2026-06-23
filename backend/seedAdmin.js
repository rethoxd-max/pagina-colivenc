const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const User = require('./models/User');
require('dotenv').config(); // Para leer las variables de .env

const MONGODB_URI = process.env.MONGODB_URI;
const ADMIN_EMAIL = 'admin@gmail.com';
const ADMIN_PASSWORD = 'admin';

const seedAdmin = async () => {
  try {
    // 1. Conectar a la base de datos
    await mongoose.connect(MONGODB_URI);
    console.log('Conectado a MongoDB...');

    // 2. Comprobar si el usuario admin ya existe
    const existingAdmin = await User.findOne({ email: ADMIN_EMAIL });
    if (existingAdmin) {
      console.log('El usuario administrador ya existe.');
      return;
    }

    // 3. Encriptar la contraseña
    const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, 10);

    // 4. Crear el nuevo usuario administrador
    const adminUser = new User({
      name: 'Administrador Local',
      email: ADMIN_EMAIL,
      password: hashedPassword,
      userTypes: ['Admin', 'Editor', 'Entrenador', 'Viewer'], // Todos los roles para pruebas
      activo: true,
    });

    await adminUser.save();
    console.log('¡Usuario administrador creado con éxito!');
    console.log(`-> Email: ${ADMIN_EMAIL}`);
    console.log(`-> Password: ${ADMIN_PASSWORD}`);

  } catch (error) {
    console.error('Error al crear el usuario administrador:', error);
  } finally {
    // 5. Desconectar de la base de datos
    await mongoose.disconnect();
    console.log('Desconectado de MongoDB.');
  }
};

seedAdmin();